import type { Question, QuizFile } from "@/lib/quiz/import";

/**
 * One format-neutral description of an exported document. Every renderer
 * (Markdown, Word, PDF) consumes this list, so question extraction, answer
 * handling and numbering live in exactly one place.
 */

export type ExportOption = {
  key: string;
  text: string;
  correct: boolean;
  explanation?: string;
};

export type ExportBlock =
  | { kind: "title"; text: string }
  | { kind: "meta"; text: string }
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string }
  | {
      kind: "question";
      number: number;
      prompt: string;
      meta: string[];
      options: ExportOption[];
      correctKeys: string[];
      explanation?: string;
    };

const ANSWER_KEYS = ["A", "B", "C", "D"] as const;
type KnownKey = (typeof ANSWER_KEYS)[number];

function isKnownKey(key: string): key is KnownKey {
  return (ANSWER_KEYS as readonly string[]).includes(key);
}

function optionText(question: Question, key: string): string {
  return isKnownKey(key) ? question.options[key] : "";
}

/**
 * The validated schema stores a single answer key, but older imports and
 * multi-select payloads can carry arrays or comma/space separated keys.
 * Normalise without dropping any correct answer.
 */
export function correctKeysOf(question: Question): string[] {
  const raw = question.correct_answer as unknown;
  const candidates = Array.isArray(raw)
    ? raw.filter((value): value is string => typeof value === "string")
    : typeof raw === "string"
      ? raw.split(/[\s,;/|]+/).filter(Boolean)
      : [];
  const keys = candidates
    .map((key) => key.trim().toUpperCase())
    .filter((key) => optionText(question, key) !== "");
  return [...new Set(keys)];
}

function sourceLabel(source: Question["question_source"]): string | null {
  if (source === "extracted") return "Past paper";
  if (source === "generated") return "AI generated";
  if (source === "adapted") return "Adapted exam";
  return null;
}

export function buildQuizDocument(quiz: QuizFile): ExportBlock[] {
  // Imported quizzes can repeat a question id; export each one once.
  const seen = new Set<string>();
  const questions = quiz.questions.filter((question) => {
    if (seen.has(question.id)) return false;
    seen.add(question.id);
    return true;
  });
  const topics = [...new Set(questions.map((question) => question.topic_reference).filter(Boolean))];
  const count = questions.length;
  const blocks: ExportBlock[] = [
    { kind: "title", text: quiz.title },
    {
      kind: "meta",
      text: `${count} question${count === 1 ? "" : "s"}${topics.length ? ` · ${topics.join(" · ")}` : ""}`,
    },
  ];

  questions.forEach((question, index) => {
    const correctKeys = correctKeysOf(question);
    const meta: string[] = [];
    if (question.topic_reference) meta.push(`Topic: ${question.topic_reference}`);
    if (question.chapter) meta.push(`Chapter: ${question.chapter}`);
    if (question.difficulty) meta.push(`Difficulty: ${question.difficulty}`);
    const source = sourceLabel(question.question_source);
    if (source) meta.push(`Source: ${source}`);
    if (question.source_reference) meta.push(`Reference: ${question.source_reference}`);

    blocks.push({
      kind: "question",
      number: index + 1,
      prompt: question.question,
      meta,
      options: ANSWER_KEYS.map((key) => ({
        key,
        text: question.options[key],
        correct: correctKeys.includes(key),
        explanation: question.option_explanations?.[key]?.trim() || undefined,
      })),
      correctKeys,
      explanation: question.explanation?.trim() || undefined,
    });
  });

  return blocks;
}

/**
 * Turns a plain text report into blocks so the same renderers can produce an
 * editable Word or PDF copy. Blank lines separate paragraphs; short all-caps
 * lines become section headings.
 */
export function buildTextDocument(title: string, text: string): ExportBlock[] {
  const blocks: ExportBlock[] = [{ kind: "title", text: title }];
  const lines = text.split(/\r?\n/);
  let paragraph: string[] = [];

  const flush = () => {
    if (paragraph.length) {
      blocks.push({ kind: "paragraph", text: paragraph.join("\n") });
      paragraph = [];
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, "");
    if (!line.trim()) {
      flush();
      continue;
    }
    const trimmed = line.trim();
    const isHeading =
      trimmed.length <= 64 &&
      /[A-Z]/.test(trimmed) &&
      trimmed === trimmed.toUpperCase() &&
      /^[A-Z0-9][A-Z0-9 .,&/'’()\-:]*$/.test(trimmed);
    if (isHeading) {
      flush();
      blocks.push({ kind: "heading", text: trimmed });
      continue;
    }
    paragraph.push(line);
  }
  flush();

  return blocks;
}
