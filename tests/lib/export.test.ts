import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import type { Question, QuizFile } from "@/lib/quiz/import";
import {
  blocksToMarkdown,
  blocksToPlainText,
  buildExportFile,
  buildQuizDocument,
  buildTextDocument,
  correctKeysOf,
  exportFilename,
} from "@/lib/export";

function question(overrides: Partial<Question> = {}): Question {
  return {
    id: "q1",
    question: "Which component stores charge in a circuit?",
    options: {
      A: "Resistor",
      B: "Inductor",
      C: "Capacitor",
      D: "Diode",
    },
    correct_answer: "C",
    topic_reference: "Passive components",
    explanation: "A capacitor stores energy in an electric field.",
    source_reference: null,
    ...overrides,
  };
}

const quiz: QuizFile = {
  title: "Digital Electronics: Signals & Logic",
  questions: [
    question(),
    question({
      id: "q2",
      question: "Which gates are universal? Select all that apply.",
      options: {
        A: "NAND",
        B: "XOR",
        C: "NOR",
        D: "AND",
      },
      correct_answer: ["A", "C"] as unknown as Question["correct_answer"],
      topic_reference: "Logic gates",
      explanation: "NAND and NOR can build every other gate.",
      chapter: "Chapter 3",
      difficulty: "medium",
      question_source: "extracted",
      source_reference: "2023 paper, Q4",
      option_explanations: { C: "NOR is also universal." },
    }),
  ],
};

/** Minimal ZIP reader: returns decompressed entry contents by name. */
function readZip(buffer: Uint8Array): Map<string, string> {
  const entries = new Map<string, string>();
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let offset = 0;
  while (offset + 30 <= buffer.length && view.getUint32(offset, true) === 0x04034b50) {
    const method = view.getUint16(offset + 8, true);
    const compressedSize = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const name = new TextDecoder().decode(buffer.subarray(offset + 30, offset + 30 + nameLength));
    const dataStart = offset + 30 + nameLength + extraLength;
    const data = buffer.subarray(dataStart, dataStart + compressedSize);
    if (compressedSize > 0) {
      entries.set(name, new TextDecoder().decode(method === 8 ? inflateRawSync(data) : data));
    }
    offset = dataStart + compressedSize;
  }
  return entries;
}

describe("export document model", () => {
  it("numbers questions, keeps every option and marks the correct one", () => {
    const blocks = buildQuizDocument(quiz);
    const questions = blocks.filter((block) => block.kind === "question");
    expect(questions).toHaveLength(2);
    const first = questions[0];
    expect(first.kind === "question" && first.number).toBe(1);
    expect(first.kind === "question" && first.prompt).toContain("stores charge");
    expect(first.kind === "question" && first.options.map((option) => option.key)).toEqual([
      "A",
      "B",
      "C",
      "D",
    ]);
    expect(
      first.kind === "question" && first.options.find((option) => option.correct)?.text
    ).toBe("Capacitor");
    expect(first.kind === "question" && first.explanation).toContain("electric field");
    expect(first.kind === "question" && first.meta).toContain("Topic: Passive components");
  });

  it("preserves multi-select answers, per-option notes and metadata", () => {
    const blocks = buildQuizDocument(quiz);
    const second = blocks.filter((block) => block.kind === "question")[1];
    if (second.kind !== "question") throw new Error("expected a question block");
    expect(second.correctKeys).toEqual(["A", "C"]);
    expect(second.meta).toContain("Chapter: Chapter 3");
    expect(second.meta).toContain("Difficulty: medium");
    expect(second.meta).toContain("Source: Past paper");
    expect(second.options.find((option) => option.key === "C")?.explanation).toBe(
      "NOR is also universal."
    );
  });

  it("exports a repeated question id once", () => {
    const duplicated: QuizFile = { title: "Dup", questions: [question(), question()] };
    const questions = buildQuizDocument(duplicated).filter((block) => block.kind === "question");
    expect(questions).toHaveLength(1);
  });

  it("normalises array answer keys and drops unknown ones", () => {
    const multi = question({ correct_answer: ["A", "D", "Z"] as unknown as Question["correct_answer"] });
    expect(correctKeysOf(multi)).toEqual(["A", "D"]);
    expect(correctKeysOf(question({ correct_answer: "b" as Question["correct_answer"] }))).toEqual([
      "B",
    ]);
  });
});

describe("markdown export", () => {
  it("keeps headings, options, correct answers and explanations", () => {
    const markdown = blocksToMarkdown(buildQuizDocument(quiz));
    expect(markdown).toContain("# Digital Electronics: Signals & Logic");
    expect(markdown).toContain("**Question 1**");
    expect(markdown).toContain("- **C.** Capacitor **← Correct**");
    expect(markdown).toContain("**Answer**\n\nC. Capacitor");
    expect(markdown).toContain("**Explanation**");
    expect(markdown).toContain("A capacitor stores energy in an electric field.");
    expect(markdown).toContain("**Answers**\n\nA. NAND\n\nC. NOR");
    expect(markdown.match(/^---$/gm)).toHaveLength(1);
  });

  it("renders a plain text variant", () => {
    const text = blocksToPlainText(buildQuizDocument(quiz));
    expect(text).toContain("Question 1");
    expect(text).toContain("C. Capacitor  (correct)");
    expect(text).toContain("Answer: C");
  });

  it("turns a text report into headings and paragraphs", () => {
    const blocks = buildTextDocument("Report", "STUDY SESSION REPORT\n\nScore: 8 of 10\n\nNOTES\nKeep going.");
    expect(blocks[0]).toEqual({ kind: "title", text: "Report" });
    expect(blocks.some((block) => block.kind === "heading" && block.text === "NOTES")).toBe(true);
    expect(blocks.some((block) => block.kind === "paragraph" && block.text.includes("Score"))).toBe(
      true
    );
  });
});

describe("export filenames", () => {
  it("builds readable, sanitised names", () => {
    expect(exportFilename("Digital Electronics: Quiz/1", "Quiz", "docx")).toBe(
      "Recall-Lab-Digital-Electronics-Quiz-1-Quiz.docx"
    );
    expect(exportFilename("Signals & Logic", "Study-Report", "pdf")).toBe(
      "Recall-Lab-Signals-Logic-Study-Report.pdf"
    );
  });

  it("falls back when the title is empty", () => {
    expect(exportFilename("   ", "Quiz", "md")).toBe("Recall-Lab-Study-Quiz-Quiz.md");
  });
});

describe("real files", () => {
  it("produces markdown and plain text blobs with the right type", async () => {
    const blocks = buildQuizDocument(quiz);
    const md = await buildExportFile({ blocks, format: "md", accent: "#B4552D", title: quiz.title });
    expect(md.filename).toBe("Recall-Lab-Digital-Electronics-Signals-Logic-Quiz.md");
    expect(md.blob.type).toContain("text/markdown");
    expect(await md.blob.text()).toContain("**Question 2**");

    const txt = await buildExportFile({
      blocks,
      format: "txt",
      accent: "#B4552D",
      title: quiz.title,
      plainText: "RAW REPORT",
    });
    expect(await txt.blob.text()).toBe("RAW REPORT");
  });

  it("produces a valid, editable .docx archive containing the quiz", async () => {
    const blocks = buildQuizDocument(quiz);
    const file = await buildExportFile({
      blocks,
      format: "docx",
      accent: "#B4552D",
      title: quiz.title,
      suffix: "Quiz",
    });
    const bytes = new Uint8Array(await file.blob.arrayBuffer());
    expect(file.filename.endsWith(".docx")).toBe(true);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);

    const entries = readZip(bytes);
    expect([...entries.keys()]).toEqual(
      expect.arrayContaining(["[Content_Types].xml", "word/document.xml"])
    );
    const documentXml = entries.get("word/document.xml") ?? "";
    expect(documentXml).toContain("Question 1");
    expect(documentXml).toContain("Capacitor");
    expect(documentXml).toContain("Question 2");
    expect(documentXml).toContain("Answer:");
  });

  it("produces a real PDF with every question and multiple pages when long", async () => {
    const longQuiz: QuizFile = {
      title: "Long Quiz",
      questions: Array.from({ length: 24 }, (_, index) =>
        question({
          id: `long-${index}`,
          question: `Question number ${index + 1}: explain the behaviour of a capacitor in a transient circuit.`,
          correct_answer: "C",
          explanation: "The capacitor charges exponentially with a time constant of RC.",
        })
      ),
    };
    const file = await buildExportFile({
      blocks: buildQuizDocument(longQuiz),
      format: "pdf",
      accent: "#B4552D",
      title: longQuiz.title,
      suffix: "Quiz",
    });
    const bytes = new Uint8Array(await file.blob.arrayBuffer());
    const text = Buffer.from(bytes).toString("latin1");
    expect(text.startsWith("%PDF-")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    const pages = text.match(/\/Type\s*\/Page[^s]/g) ?? [];
    expect(pages.length).toBeGreaterThan(1);
  }, 30000);
});
