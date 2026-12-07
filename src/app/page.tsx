"use client";

import { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Topbar, useAppearanceState } from "@/components/Topbar";
import {
  CopyIcon,
  DownloadIcon,
  FileInputIcon,
  FocusIcon,
  PlusIcon,
  SparklesIcon,
  UploadIcon,
} from "@/components/Icons";
import { useSpotlightSurface } from "@/components/useSpotlight";
import { copyText } from "@/lib/clipboard";
import { validateQuiz, type AnswerKey, type QuizFile } from "@/lib/quiz/import";
import {
  formatLocalTimestamp,
  createStudySession,
  createStudySessionUrl,
  decodeStudySession,
  localSessionDefinitionKey,
  MAX_SESSION_FILE_BYTES,
  parseStudySession,
  serializeStudySession,
  type StudySession,
} from "@/lib/quiz/session";
import { parseSessionProgress, restoreProgressAttempts, sessionProgressKey, type SessionProgress } from "@/lib/quiz/progress";
import { makeStudyReport } from "@/lib/quiz/report";
import { makeQuestionPrompt } from "@/lib/quiz/prompt";
import { InvalidSessionLanding, SessionLanding } from "./session-landing";
import { classifyDocument } from "@/lib/document/classification";
import { processDocumentsInBrowser } from "@/lib/document/browser-pipeline";
import type { DocumentType } from "@/lib/document/types";
import { buildStudyPackage } from "@/lib/export/external-package";
import { validateExternalAiJson, type ImportValidationResult } from "@/lib/quiz/import-validation";
import ExportMenu, { type ExportOptionSpec } from "@/components/ExportMenu";
import { buildExportFile, buildQuizDocument, buildTextDocument, type ExportFile, type ExportFormat } from "@/lib/export";

type Attempt = { selected: AnswerKey; correct: boolean };

const QUIZ_EXPORT_FORMATS: ExportOptionSpec[] = [
  { format: "md", label: "Markdown", hint: ".md · plain text" },
  { format: "docx", label: "Word document", hint: ".docx · editable" },
  { format: "pdf", label: "PDF document", hint: ".pdf · print ready" },
];

const REPORT_EXPORT_FORMATS: ExportOptionSpec[] = [
  { format: "txt", label: "Plain text", hint: ".txt · quick notes" },
  ...QUIZ_EXPORT_FORMATS,
];

type UploadedFileItem = {
  id: string;
  file: File;
  name: string;
  size: number;
  detectedType: DocumentType;
};

const exampleQuiz: QuizFile = {
  title: "Sample: Active recall",
  questions: [
    {
      id: "q1",
      question: "What is the main purpose of active recall?",
      options: {
        A: "To retrieve information from memory",
        B: "To reread the same page several times",
        C: "To highlight every sentence",
        D: "To avoid testing yourself",
      },
      correct_answer: "A",
      topic_reference: "Study methods",
      explanation:
        "Active recall strengthens learning by making you retrieve information from memory instead of only reviewing it passively.",
      source_reference: null,
    },
  ],
};

function prettyError(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function download(name: string, content: string | Blob, type = "text/plain;charset=utf-8") {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function slug(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "study-quiz";
}

export default function Home() {
  const { theme, toggleTheme, accent, setAccent } = useAppearanceState();

  // Manual JSON / Prompt States (Retained for secondary import)
  const [jsonText, setJsonText] = useState("");
  const [quiz, setQuiz] = useState<QuizFile | null>(null);
  const [attempts, setAttempts] = useState<Record<string, Attempt>>({});
  const [index, setIndex] = useState(0);
  const [choice, setChoice] = useState<AnswerKey | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [questionCount, setQuestionCount] = useState(10);
  const [focus, setFocus] = useState("");
  const [copyState, setCopyState] = useState<"idle" | "copying" | "copied" | "error">("idle");
  const [copyError, setCopyError] = useState("");
  const [manualCopy, setManualCopy] = useState(false);

  // In-App AI Generation & Multi-Document State
  const [uploadedFiles, setUploadedFiles] = useState<UploadedFileItem[]>([]);
  const [difficulty, setDifficulty] = useState<"mixed" | "easy" | "medium" | "hard">("mixed");
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationStage, setGenerationStage] = useState<string>("");
  const [generationMessage, setGenerationMessage] = useState<string>("");
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Interaction state: focused study layout, question direction and hover peek
  const [focusMode, setFocusMode] = useState(false);
  const [navDirection, setNavDirection] = useState<"next" | "prev">("next");
  const [peek, setPeek] = useState<{ index: number; left: number; top: number } | null>(null);
  const questionHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const lastIndexRef = useRef(0);
  const modalRef = useRef<HTMLDivElement | null>(null);

  useSpotlightSurface();

  // External AI Export & Import Modal State
  const [isExportingZip, setIsExportingZip] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importInputText, setImportInputText] = useState("");
  const [importResult, setImportResult] = useState<ImportValidationResult | null>(null);
  const [importConfirmOverwrite, setImportConfirmOverwrite] = useState(false);
  const [isComposerOpen, setIsComposerOpen] = useState(false);
  const [composerMode, setComposerMode] = useState<"upload" | "json">("upload");
  const [hoveredActionHint, setHoveredActionHint] = useState("");

  // Shared Session State
  const [sharedSession, setSharedSession] = useState<StudySession | null>(null);
  const [activeSession, setActiveSession] = useState<StudySession | null>(null);
  const [sessionLink, setSessionLink] = useState("");
  const [sessionLinkError, setSessionLinkError] = useState("");
  const [sessionFileError, setSessionFileError] = useState("");
  const [sessionCopyState, setSessionCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [sessionCopyError, setSessionCopyError] = useState("");
  const [reportCopyState, setReportCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [reportCopyError, setReportCopyError] = useState("");
  const [attemptCompletedAt, setAttemptCompletedAt] = useState<string | null>(null);
  const [attemptCompletedLocal, setAttemptCompletedLocal] = useState<string | null>(null);
  const [progressWarning, setProgressWarning] = useState("");
  const copiedTimer = useRef<number | NodeJS.Timeout | null>(null);
  const copyLock = useRef(false);

  const complete = Boolean(quiz && quiz.questions.every((q) => attempts[q.id]));
  const score = useMemo(
    () => (quiz ? quiz.questions.reduce((total, q) => total + (attempts[q.id]?.correct ? 1 : 0), 0) : 0),
    [quiz, attempts]
  );
  const topicStats = useMemo(() => {
    if (!quiz) return [];
    const groups = new Map<string, { total: number; missed: number }>();
    quiz.questions.forEach((q) => {
      const group = groups.get(q.topic_reference) ?? { total: 0, missed: 0 };
      group.total += 1;
      if (attempts[q.id] && !attempts[q.id].correct) group.missed += 1;
      groups.set(q.topic_reference, group);
    });
    return [...groups.entries()]
      .map(([topic, stats]) => ({ topic, ...stats }))
      .sort((a, b) => b.missed - a.missed || b.total - a.total);
  }, [quiz, attempts]);

  const report = useMemo(
    () =>
      quiz && complete
        ? makeStudyReport({
            quiz,
            attempts,
            score,
            topics: topicStats,
            session: activeSession,
            completedAt: attemptCompletedAt,
            completedLocal: attemptCompletedLocal,
          })
        : "",
    [quiz, complete, attempts, score, topicStats, activeSession, attemptCompletedAt, attemptCompletedLocal]
  );
  const exportQuiz = useCallback(
    (format: ExportFormat): Promise<ExportFile> => {
      if (!quiz) throw new Error("No quiz is loaded.");
      return buildExportFile({
        blocks: buildQuizDocument(quiz),
        format,
        accent,
        title: quiz.title,
        suffix: "Quiz",
      });
    },
    [quiz, accent]
  );

  const exportReport = useCallback(
    (format: ExportFormat): Promise<ExportFile> => {
      if (!quiz) throw new Error("No quiz is loaded.");
      if (!report.trim()) throw new Error("The study report is not ready yet.");
      return buildExportFile({
        blocks: buildTextDocument(`${quiz.title} — Study Report`, report),
        format,
        accent,
        title: quiz.title,
        suffix: "Study-Report",
        plainText: report,
      });
    },
    [quiz, report, accent]
  );

  useEffect(() => {
    const url = new URL(window.location.href);
    const localId = url.searchParams.get("localSession");
    if (localId !== null) {
      try {
        if (!/^[A-Za-z0-9_-]{8,128}$/.test(localId)) throw new Error("The local session reference is invalid.");
        const serialized = window.localStorage.getItem(localSessionDefinitionKey(localId));
        if (!serialized)
          throw new Error(
            "This large session was saved only in the original browser. Re-open the session JSON file on this device."
          );
        const session = parseStudySession(serialized);
        if (session.session_id !== localId) throw new Error("The saved session ID does not match this link.");
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSharedSession(session);
        try {
          setSessionLink(createStudySessionUrl(session, `${url.origin}${url.pathname}`));
        } catch (cause) {
          setSessionLink("");
          setSessionLinkError(prettyError(cause));
        }
        return;
      } catch (cause) {
        setSessionLinkError(prettyError(cause));
        return;
      }
    }
    if (!url.searchParams.has("session")) return;
    try {
      const session = decodeStudySession(url.searchParams.get("session") ?? "");
      setSharedSession(session);
      setSessionLink(url.href);
      setSessionLinkError("");
      setSessionFileError("");
    } catch (cause) {
      setSessionLinkError(prettyError(cause));
    }
  }, []);

  useEffect(() => {
    if (!activeSession || !quiz) return;
    const answers = Object.fromEntries(
      Object.entries(attempts).map(([id, attempt]) => [id, attempt.selected])
    );
    const progress = {
      version: 1,
      session_id: activeSession.session_id,
      answers,
      current_index: index,
      completed_at: attemptCompletedAt,
      completed_local: attemptCompletedLocal,
    };
    try {
      window.localStorage.setItem(sessionProgressKey(activeSession.session_id), JSON.stringify(progress));
    } catch {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setProgressWarning("This browser could not save local progress. Keep this tab open to finish your attempt.");
    }
  }, [activeSession, quiz, attempts, index, attemptCompletedAt, attemptCompletedLocal]);

  // Move reading focus to the new question so keyboard and screen-reader users
  // follow the session without the layout jumping.
  useEffect(() => {
    if (!quiz || lastIndexRef.current === index) return;
    lastIndexRef.current = index;
    questionHeadingRef.current?.focus();
  }, [index, quiz]);

  // Dialog behaviour: Escape closes, background scroll locks, focus returns.
  useEffect(() => {
    if (!isImportModalOpen) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsImportModalOpen(false);
    };
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKeyDown);
    modalRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.();
    };
  }, [isImportModalOpen]);

  // Handle file additions
  function handleFiles(files: FileList | File[]) {
    const nextList: UploadedFileItem[] = [...uploadedFiles];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const lower = file.name.toLowerCase();
      if (!lower.endsWith(".pdf") && !lower.endsWith(".txt")) {
        setError(`"${file.name}" is not supported. Please upload PDF or TXT files.`);
        continue;
      }
      const detectedType = classifyDocument(file.name, "");
      nextList.push({
        id: `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        file,
        name: file.name,
        size: file.size,
        detectedType,
      });
    }
    setUploadedFiles(nextList);
    setError("");
  }

  function removeFile(id: string) {
    setUploadedFiles(uploadedFiles.filter((f) => f.id !== id));
  }

  // Export for External AI as ZIP Package
  async function handleExportExternalPackage() {
    if (uploadedFiles.length === 0) {
      setError("Please upload at least one study document before exporting.");
      return;
    }
    setError("");
    setIsExportingZip(true);
    setNotice("Packaging reference materials, instructions, and schemas into ZIP...");

    try {
      const pkg = await buildStudyPackage({
        files: uploadedFiles.map((u) => ({ name: u.name, file: u.file })),
        questionCount,
        focus: focus.trim() || undefined,
        difficulty: difficulty !== "mixed" ? difficulty : undefined,
      });

      download(pkg.filename, pkg.zipBlob);
      setNotice(
        `Exported "${pkg.filename}". Upload references/ and AI_PROMPT.md to ChatGPT, Claude, or another AI, then import the resulting JSON here.`
      );
    } catch (err) {
      setError(`Failed to build study package: ${prettyError(err)}`);
    } finally {
      setIsExportingZip(false);
    }
  }

  // Import External AI JSON Handlers
  function handleImportFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? "");
      setImportInputText(text);
      const res = validateExternalAiJson(text);
      setImportResult(res);
      setImportConfirmOverwrite(false);
    };
    reader.onerror = () => {
      setImportResult({
        success: false,
        errors: ["Could not read the uploaded JSON file."],
        warnings: [],
      });
    };
    reader.readAsText(file);
  }

  function handleValidateImport() {
    const res = validateExternalAiJson(importInputText);
    setImportResult(res);
    setImportConfirmOverwrite(false);
  }

  function handleConfirmImport() {
    if (!importResult?.success || !importResult.quiz) return;

    // Check if an existing quiz with answers is currently in progress
    if (!importConfirmOverwrite && quiz && Object.keys(attempts).length > 0) {
      setImportConfirmOverwrite(true);
      return;
    }

    const importedQuiz = importResult.quiz;
    setQuiz(importedQuiz);
    setActiveSession(null);
    setAttempts({});
    setIndex(0);
    setChoice(null);
    setRevealed(false);
    setAttemptCompletedAt(null);
    setAttemptCompletedLocal(null);
    setError("");
    setNotice(`Successfully imported "${importedQuiz.title}" with ${importedQuiz.questions.length} questions.`);
    setIsImportModalOpen(false);
    setImportInputText("");
    setImportResult(null);
    setImportConfirmOverwrite(false);
  }

  // Generate Questions via In-App AI
  async function triggerAiGeneration() {
    if (uploadedFiles.length === 0) {
      setError("Please upload at least one study document (textbook, past paper, or notes).");
      return;
    }
    setError("");
    setNotice("");
    setIsGenerating(true);
    setGenerationStage("validating");
    setGenerationMessage("Analyzing learning materials in browser...");

    try {
      // Step 1: Process documents locally in browser memory
      const processed = await processDocumentsInBrowser(
        uploadedFiles.map((item) => item.file),
        {
          questionCount,
          focus: focus.trim() || undefined,
          difficulty: difficulty !== "mixed" ? difficulty : undefined,
        },
        (p) => {
          setGenerationStage(p.stage);
          setGenerationMessage(p.message);
        }
      );

      // Step 2: Send structured text excerpts, chunks, and metadata to API for AI generation
      setGenerationStage("generating");
      setGenerationMessage(
        `Generating ${questionCount} grounded questions with AI...`
      );

      const clientJobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      let pollActive = true;
      const progressPollTimer = setInterval(async () => {
        if (!pollActive) return;
        try {
          const pollRes = await fetch(`/api/quiz?jobId=${clientJobId}`);
          if (!pollRes.ok) return;
          const jobData = await pollRes.json();
          if (jobData.progress?.message) {
            setGenerationStage(jobData.progress.stage || "generating");
            setGenerationMessage(jobData.progress.message);
          }
        } catch {
          // Ignore polling errors while main request is inflight
        }
      }, 1000);

      try {
        const res = await fetch("/api/quiz", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jobId: clientJobId,
            document: processed.masterDoc,
            options: {
              questionCount,
              focus: focus.trim() || undefined,
              difficulty: difficulty !== "mixed" ? difficulty : undefined,
            },
            assessmentContext: processed.assessmentContext,
          }),
        });

        pollActive = false;
        clearInterval(progressPollTimer);

        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          const status = res.status;
          let errorMessage = errJson.error || "Failed to generate quiz.";
          if (status === 413 || errJson.code === "AI_REQUEST_TOO_LARGE") {
            errorMessage = `Request too large for Groq model token limit: ${errJson.error || "Material exceeded token limit"}.`;
          } else if (status === 429 || errJson.code === "RATE_LIMITED") {
            errorMessage = "Groq free-tier rate limit reached. Please wait a moment and try again.";
          } else if (status === 503 || errJson.code === "AI_SERVER_UNAVAILABLE") {
            errorMessage = "Groq service is temporarily busy or unavailable. Please retry in a few moments.";
          } else if (status === 404 || errJson.code === "AI_MODEL_NOT_FOUND") {
            errorMessage = errJson.error || "Configured Groq model was not found.";
          } else if (status === 401 || status === 403 || errJson.code === "AI_AUTH_ERROR") {
            errorMessage = "Groq authentication failed. Please check your GROQ_API_KEY.";
          }
          throw new Error(errorMessage);
        }

        const resData = await res.json();

        if (resData.quiz) {
          const constructedQuiz: QuizFile = {
            title: resData.quiz.title || `Quiz (${uploadedFiles[0]?.name || "Recall Lab"})`,
            questions: resData.quiz.questions,
          };
          setQuiz(constructedQuiz);
          setActiveSession(null);
          setAttempts({});
          setIndex(0);
          setChoice(null);
          setRevealed(false);
          setAttemptCompletedAt(null);
          setAttemptCompletedLocal(null);
          setIsGenerating(false);
          setNotice(
            `Generated ${constructedQuiz.questions.length} questions grounded in your learning materials.`
          );
        } else if (resData.jobId) {
          // Poll job progress if asynchronous
          const pollInterval = setInterval(async () => {
            try {
              const pollRes = await fetch(`/api/quiz?jobId=${resData.jobId}`);
              if (!pollRes.ok) return;
              const jobData = await pollRes.json();

              if (jobData.progress) {
                setGenerationStage(jobData.progress.stage);
                setGenerationMessage(jobData.progress.message || "Generating questions...");
              }

              if (jobData.progress?.stage === "complete" && jobData.quizId) {
                clearInterval(pollInterval);
                const quizRes = await fetch(`/api/quiz/${jobData.quizId}`);
                if (!quizRes.ok) throw new Error("Could not load the generated quiz.");
                const quizData = await quizRes.json();

                const constructedQuiz: QuizFile = {
                  title: `Quiz (${uploadedFiles[0]?.name || "Recall Lab"})`,
                  questions: quizData.questions,
                };
                setQuiz(constructedQuiz);
                setActiveSession(null);
                setAttempts({});
                setIndex(0);
                setChoice(null);
                setRevealed(false);
                setAttemptCompletedAt(null);
                setAttemptCompletedLocal(null);
                setIsGenerating(false);
                setNotice(
                  `Generated ${constructedQuiz.questions.length} questions grounded in your learning materials.`
                );
              } else if (jobData.progress?.stage === "failed" || jobData.error) {
                clearInterval(pollInterval);
                setIsGenerating(false);
                setError(jobData.error?.message || "Generation failed. Please retry.");
              }
            } catch (pollErr) {
              clearInterval(pollInterval);
              setIsGenerating(false);
              setError(prettyError(pollErr));
            }
          }, 1500);
        }
      } finally {
        pollActive = false;
        clearInterval(progressPollTimer);
      }
    } catch (err) {
      setIsGenerating(false);
      setError(prettyError(err));
    }
  }

  function showSharedSession(session: StudySession) {
    setSharedSession(session);
    setSessionLinkError("");
    setSessionFileError("");
    setSessionCopyState("idle");
    setSessionCopyError("");
    try {
      const link = createStudySessionUrl(session, `${window.location.origin}${window.location.pathname}`);
      setSessionLink(link);
      window.history.replaceState(null, "", link);
      setSessionLinkError("");
    } catch (cause) {
      setSessionLink("");
      setSessionLinkError(prettyError(cause));
      try {
        window.localStorage.setItem(localSessionDefinitionKey(session.session_id), serializeStudySession(session));
        const localUrl = new URL(window.location.href);
        localUrl.searchParams.delete("session");
        localUrl.searchParams.set("localSession", session.session_id);
        window.history.replaceState(null, "", localUrl.href);
      } catch (cacheError) {
        setSessionFileError(
          `${prettyError(cacheError)} Refresh recovery for this oversized session requires reopening its JSON file.`
        );
      }
    }
  }

  function createSessionFromJson(raw: string) {
    try {
      const validatedQuiz = validateQuiz(JSON.parse(raw));
      showSharedSession(createStudySession(validatedQuiz));
      setError("");
      setNotice("");
    } catch (cause) {
      setError(prettyError(cause));
      setNotice("");
    }
  }

  function onSessionFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > MAX_SESSION_FILE_BYTES) {
      setSessionFileError("The session JSON exceeds the 10 MB import limit.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        showSharedSession(parseStudySession(String(reader.result ?? "")));
      } catch (cause) {
        setSessionFileError(prettyError(cause));
      }
    };
    reader.onerror = () => setSessionFileError("The session JSON file could not be read.");
    reader.readAsText(file);
  }

  function downloadSharedSession() {
    if (!sharedSession) return;
    try {
      download(
        `${slug(sharedSession.title)}-study-session.json`,
        serializeStudySession(sharedSession),
        "application/json;charset=utf-8"
      );
    } catch (cause) {
      setSessionFileError(prettyError(cause));
    }
  }

  async function copySessionLink() {
    if (!sessionLink) return;
    setSessionCopyState("idle");
    setSessionCopyError("");
    try {
      await copyText(sessionLink);
      setSessionCopyState("copied");
    } catch (cause) {
      setSessionCopyState("error");
      setSessionCopyError(`Could not copy the share link: ${prettyError(cause)}`);
    }
  }

  function startStudySession(session: StudySession) {
    let saved: SessionProgress | null = null;
    let storageUnavailable = false;
    try {
      saved = parseSessionProgress(window.localStorage.getItem(sessionProgressKey(session.session_id)), session);
    } catch {
      storageUnavailable = true;
    }
    const restored = restoreProgressAttempts(saved, session.quiz);
    const currentQuestion = session.quiz.questions[saved?.current_index ?? 0];
    setActiveSession(session);
    setQuiz(session.quiz);
    setAttempts(restored);
    setIndex(saved?.current_index ?? 0);
    setChoice(saved?.answers[currentQuestion.id] ?? null);
    setRevealed(Boolean(saved?.answers[currentQuestion.id]));
    setAttemptCompletedAt(saved?.completed_at ?? null);
    setAttemptCompletedLocal(saved?.completed_local ?? null);
    setError("");
    setProgressWarning(
      storageUnavailable ? "Local storage is unavailable. Your progress will last only while this tab remains open." : ""
    );
  }

  function restartStudySession() {
    if (!activeSession) return;
    try {
      window.localStorage.removeItem(sessionProgressKey(activeSession.session_id));
      setProgressWarning("");
    } catch {
      setProgressWarning("Local storage could not clear the previous attempt; the restarted quiz remains available in this tab.");
    }
    setQuiz(activeSession.quiz);
    setAttempts({});
    setIndex(0);
    setChoice(null);
    setRevealed(false);
    setAttemptCompletedAt(null);
    setAttemptCompletedLocal(null);
  }

  async function copyStudyReport() {
    if (!report) return;
    setReportCopyState("idle");
    setReportCopyError("");
    try {
      await copyText(report);
      setReportCopyState("copied");
    } catch (cause) {
      setReportCopyState("error");
      setReportCopyError(`Could not copy the study report: ${prettyError(cause)}`);
    }
  }

  function returnToImport() {
    const url = new URL(window.location.href);
    url.searchParams.delete("session");
    url.searchParams.delete("localSession");
    window.history.replaceState(null, "", url.href);
    setSharedSession(null);
    setActiveSession(null);
    if (!quiz) setAttempts({});
    setSessionLinkError("");
    setSessionFileError("");
  }

  function loadJson(raw: string) {
    try {
      const parsed = validateQuiz(JSON.parse(raw));
      setQuiz(parsed);
      setActiveSession(null);
      setAttempts({});
      setIndex(0);
      setChoice(null);
      setRevealed(false);
      setAttemptCompletedAt(null);
      setAttemptCompletedLocal(null);
      setError("");
      setNotice(
        `Loaded ${parsed.questions.length} questions. Your answers stay in this browser tab until you close or restart the session.`
      );
    } catch (e) {
      setQuiz(null);
      setError(prettyError(e));
      setNotice("");
    }
  }

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".json")) {
      setError("Choose a .json quiz file.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result ?? "");
      setJsonText(raw);
      loadJson(raw);
    };
    reader.onerror = () => setError("Could not read that file.");
    reader.readAsText(file);
  }

  function submitAnswer() {
    if (!quiz || !choice || revealed) return;
    const question = quiz.questions[index];
    const nextAttempts = { ...attempts, [question.id]: { selected: choice, correct: choice === question.correct_answer } };
    setAttempts(nextAttempts);
    setRevealed(true);
    if (quiz.questions.every((item) => nextAttempts[item.id])) {
      const completed = new Date();
      setAttemptCompletedAt(completed.toISOString());
      setAttemptCompletedLocal(formatLocalTimestamp(completed));
    }
  }

  function goToQuestion(targetIndex: number) {
    if (!quiz) return;
    const bounded = Math.max(0, Math.min(targetIndex, quiz.questions.length - 1));
    setNavDirection(bounded >= index ? "next" : "prev");
    const targetQuestion = quiz.questions[bounded];
    const existingAttempt = attempts[targetQuestion.id];
    setIndex(bounded);
    setChoice(existingAttempt?.selected ?? null);
    setRevealed(Boolean(existingAttempt));
  }

  function advance() {
    if (!quiz) return;
    if (index + 1 < quiz.questions.length) {
      goToQuestion(index + 1);
    }
  }

  // Contextual peek: real question data, anchored beside the navigator tile.
  function showQuestionPeek(element: HTMLElement, qIndex: number) {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    const rect = element.getBoundingClientRect();
    const left = Math.min(rect.right + 14, window.innerWidth - 268 - 16);
    const top = Math.min(Math.max(rect.top - 12, 16), window.innerHeight - 168);
    setPeek({ index: qIndex, left, top });
  }

  function renderTopbar(statusLabel?: string) {
    return (
      <Topbar
        theme={theme}
        onToggleTheme={toggleTheme}
        accent={accent}
        onChangeAccent={setAccent}
        statusLabel={statusLabel}
      />
    );
  }

  async function copy(text: string, label: string) {
    if (!text.trim() || copyLock.current) return;
    copyLock.current = true;
    const isPrompt = label === "AI prompt";
    if (isPrompt) {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      setCopyState("copying");
      setCopyError("");
      setManualCopy(false);
    }
    try {
      await copyText(text);
      setNotice(`${label} copied to clipboard.`);
      if (isPrompt) {
        setCopyState("copied");
        copiedTimer.current = window.setTimeout(() => {
          setCopyState("idle");
          copiedTimer.current = null;
        }, 1800);
      }
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : "The browser did not provide more detail.";
      if (isPrompt) {
        setCopyState("error");
        setCopyError(`Could not copy: ${reason} Select the prompt below and copy it manually.`);
        setManualCopy(true);
      }
    } finally {
      copyLock.current = false;
    }
  }

  if (sharedSession && !activeSession) {
    return (
      <SessionLanding
        session={sharedSession}
        shareLink={sessionLink}
        shareError={sessionLinkError}
        importError={sessionFileError}
        copyState={sessionCopyState}
        copyError={sessionCopyError}
        returnLabel={quiz ? "Return to current quiz" : "Return to quiz import"}
        onStart={() => startStudySession(sharedSession)}
        onCopyLink={copySessionLink}
        onDownload={downloadSharedSession}
        onImportFile={onSessionFile}
        onHome={returnToImport}
        topbar={renderTopbar("shared session")}
      />
    );
  }

  if (sessionLinkError && !sharedSession) {
    return (
      <InvalidSessionLanding
        message={sessionLinkError}
        importError={sessionFileError}
        onImportFile={onSessionFile}
        onHome={returnToImport}
        topbar={renderTopbar("session error")}
      />
    );
  }

  if (quiz && complete) {
    return (
      <Results
        quiz={quiz}
        attempts={attempts}
        score={score}
        topicStats={topicStats}
        report={report}
        exportQuiz={exportQuiz}
        exportReport={exportReport}
        session={activeSession}
        completedAt={attemptCompletedAt}
        completedLocal={attemptCompletedLocal}
        reportCopyState={reportCopyState}
        reportCopyError={reportCopyError}
        onCopyReport={copyStudyReport}
        onRestart={activeSession ? restartStudySession : undefined}
        topbar={renderTopbar("session complete")}
        onNew={() => {
          if (activeSession) {
            setQuiz(null);
            setActiveSession(null);
            setAttempts({});
          } else {
            setQuiz(null);
            setSharedSession(null);
            setAttempts({});
            setJsonText("");
            setNotice("");
            setError("");
          }
        }}
      />
    );
  }

  if (quiz) {
    const q = quiz.questions[index];
    const response = attempts[q.id];
    const answeredCount = Object.keys(attempts).length;
    const peeked = peek ? quiz.questions[peek.index] : null;
    return (
      <main className={`app-shell ${focusMode ? "focus-mode" : ""}`}>
        {renderTopbar(`session: ${answeredCount}/${quiz.questions.length} confirmed`)}
        <section className="quiz-workspace">
          <aside className="quiz-sidebar" aria-label="Session navigator">
            <div className="quiz-sidebar-header">
              <span className="eyebrow">Active session</span>
              <h2 className="quiz-sidebar-title">{activeSession?.title ?? quiz.title}</h2>
            </div>
            <div className="sidebar-progress-meta">
              <span>Progress</span>
              <span>
                {answeredCount}/{quiz.questions.length}
              </span>
            </div>
            <div className="progress-track">
              <span style={{ width: `${(answeredCount / quiz.questions.length) * 100}%` }} />
            </div>

            <div className="question-nav-grid" role="navigation" aria-label="Question list">
              {quiz.questions.map((item, qIdx) => {
                const itemAttempt = attempts[item.id];
                const isActive = qIdx === index;
                const statusClass = itemAttempt
                  ? itemAttempt.correct
                    ? "answered-good"
                    : "answered-bad"
                  : "";
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`q-nav-btn ${isActive ? "active" : ""} ${statusClass}`}
                    onClick={() => goToQuestion(qIdx)}
                    onMouseEnter={(event) => showQuestionPeek(event.currentTarget, qIdx)}
                    onMouseLeave={() => setPeek(null)}
                    onFocus={(event) => showQuestionPeek(event.currentTarget, qIdx)}
                    onBlur={() => setPeek(null)}
                    aria-label={`Question ${qIdx + 1}`}
                    aria-current={isActive ? "step" : undefined}
                  >
                    {String(qIdx + 1).padStart(2, "0")}
                  </button>
                );
              })}
            </div>

            <div className="sidebar-actions">
              <ExportMenu
                label="Download Q&A"
                options={QUIZ_EXPORT_FORMATS}
                build={exportQuiz}
                heading="Download quiz"
              />
              {!activeSession && (
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => showSharedSession(createStudySession(quiz))}
                >
                  Share quiz <span>↗</span>
                </button>
              )}
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setQuiz(null);
                  setAttempts({});
                  if (activeSession) setActiveSession(null);
                  else setNotice("Your session has been cleared.");
                }}
              >
                End session
              </button>
            </div>
          </aside>

          <div className="quiz-main">
            <div className="quiz-heading">
              <span className="eyebrow">Question {String(index + 1).padStart(2, "0")}</span>
              <div className="quiz-heading-right">
                <button
                  type="button"
                  className="focus-toggle"
                  onClick={() => setFocusMode((value) => !value)}
                  aria-pressed={focusMode}
                  aria-label={focusMode ? "Exit focus mode" : "Enter focus mode"}
                  data-tip={focusMode ? "Focus mode · on" : "Focus mode · off"}
                >
                  <FocusIcon size={15} />
                  <span>{focusMode ? "Exit focus" : "Focus"}</span>
                </button>
                <span className="count">
                  {index + 1} <span>of {quiz.questions.length}</span>
                </span>
              </div>
            </div>
            {activeSession && (
              <p className="session-progress-note">
                Session {activeSession.session_id} · your answers are saved in this browser only.
              </p>
            )}
            {progressWarning && (
              <p className="inline-notice" role="status">
                {progressWarning}
              </p>
            )}

            <div className="quiz-card" key={q.id} data-dir={navDirection}>
              <div className="chat-turn-header">
                <span className="chat-role-badge">
                  <span>&gt;_</span> recall.tutor
                </span>
                <div className="question-meta">
                  {q.question_source && (
                    <span className={`source-badge source-${q.question_source}`}>
                      {q.question_source === "extracted"
                        ? "Past Paper"
                        : q.question_source === "adapted"
                        ? "Adapted Exam"
                        : "AI Generated"}
                    </span>
                  )}
                  {q.chapter && <span>{q.chapter}</span>}
                  <span>{q.topic_reference}</span>
                  {q.source_reference && <span>{q.source_reference}</span>}
                </div>
              </div>

              <h1 ref={questionHeadingRef} tabIndex={-1}>
                {q.question}
              </h1>

              <div className="answer-list">
                {(["A", "B", "C", "D"] as AnswerKey[]).map((key) => (
                  <button
                    key={key}
                    className={`answer-option spotlight ${choice === key ? "chosen" : ""} ${
                      revealed && key === q.correct_answer ? "right-option" : ""
                    } ${revealed && choice === key && !response?.correct ? "wrong-option" : ""}`}
                    onClick={() => !revealed && setChoice(key)}
                    disabled={revealed}
                    aria-pressed={choice === key}
                  >
                    <span className="answer-letter">{key}</span>
                    <span>{q.options[key]}</span>
                    {revealed && key === q.correct_answer && <span className="option-mark">Correct</span>}
                  </button>
                ))}
              </div>

              {revealed && (
                <div
                  className={`explanation ${response?.correct ? "explanation-good" : "explanation-review"}`}
                  role="status"
                  aria-live="polite"
                >
                  <strong>{response?.correct ? "✓ That’s right" : `✕ The correct answer is ${q.correct_answer}`}</strong>
                  <p>{q.explanation}</p>
                </div>
              )}

              <div className="quiz-actions">
                <span className="quiet-label">{answeredCount} confirmed</span>
                <div className="quiz-action-buttons">
                  {index > 0 && (
                    <button
                      type="button"
                      className="button-secondary"
                      onClick={() => goToQuestion(index - 1)}
                    >
                      <span>←</span> Previous
                    </button>
                  )}
                  <ExportMenu
                    label="Download Q&A"
                    options={QUIZ_EXPORT_FORMATS}
                    build={exportQuiz}
                    heading="Download quiz"
                    align="end"
                  />
                  {!revealed ? (
                    <button className="button-primary" disabled={!choice} onClick={submitAnswer}>
                      Check answer <span>→</span>
                    </button>
                  ) : (
                    <button className="button-primary" onClick={advance}>
                      {index + 1 === quiz.questions.length ? "See your results" : "Next question"} <span>→</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Rendered outside the glass sidebar: its backdrop-filter would
            otherwise become the containing block for this fixed preview. */}
        {peek && peeked && (
          <div className="hover-peek" style={{ left: peek.left, top: peek.top }} aria-hidden="true">
            <span className="hover-peek-eyebrow">
              Question {peek.index + 1} ·{" "}
              {attempts[peeked.id]
                ? attempts[peeked.id].correct
                  ? "answered, correct"
                  : "answered, review"
                : "not answered"}
            </span>
            <strong>{peeked.question}</strong>
            <span className="hover-peek-meta">
              {peeked.topic_reference}
              {peeked.chapter ? ` · ${peeked.chapter}` : ""}
            </span>
          </div>
        )}
      </main>
    );
  }

  const aiPrompt = makeQuestionPrompt(questionCount, focus);

  function openComposer(mode?: "upload" | "json") {
    if (mode) setComposerMode(mode);
    setIsComposerOpen(true);
  }

  return (
    <main className="app-shell">
      {renderTopbar()}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".pdf,.txt,application/pdf,text/plain"
        style={{ display: "none" }}
        onChange={(e) => {
          if (e.target.files?.length) {
            handleFiles(e.target.files);
            openComposer("upload");
          }
        }}
      />

      <section className="minimal-landing">
        <div className="minimal-hero stagger">
          <h1>
            Make your study materials <em>ask you questions.</em>
          </h1>
          <p className="minimal-subtitle">
            Turn your notes, slides and documents into questions that help you actively recall what
            you’ve learned.
          </p>

          <button
            type="button"
            className="plus-trigger"
            aria-expanded={isComposerOpen}
            onClick={() => setIsComposerOpen((open) => !open)}
          >
            <span className="plus-circle" aria-hidden="true">
              <PlusIcon size={20} />
            </span>
            <span className="plus-title">Add study material</span>
            <span className="plus-sub">Upload a file or paste your content</span>
          </button>

          <div className="icon-action-bar" role="toolbar" aria-label="Study workspace actions">
            <button
              type="button"
              className="icon-action-btn"
              onClick={() => {
                openComposer("upload");
                triggerAiGeneration();
              }}
              disabled={isGenerating || uploadedFiles.length === 0}
              aria-label="Generate questions from your material"
              onMouseEnter={() => setHoveredActionHint("Generate questions from your material")}
              onMouseLeave={() => setHoveredActionHint("")}
              onFocus={() => setHoveredActionHint("Generate questions from your material")}
              onBlur={() => setHoveredActionHint("")}
            >
              <SparklesIcon size={17} />
              <span className="icon-action-tooltip">Generate questions from your material</span>
            </button>

            <button
              type="button"
              className="icon-action-btn"
              onClick={() => {
                openComposer("upload");
                fileInputRef.current?.click();
              }}
              aria-label="Upload your study material"
              onMouseEnter={() => setHoveredActionHint("Upload your study material")}
              onMouseLeave={() => setHoveredActionHint("")}
              onFocus={() => setHoveredActionHint("Upload your study material")}
              onBlur={() => setHoveredActionHint("")}
            >
              <UploadIcon size={17} />
              <span className="icon-action-tooltip">Upload your study material</span>
            </button>

            <button
              type="button"
              className="icon-action-btn"
              onClick={handleExportExternalPackage}
              disabled={isExportingZip || uploadedFiles.length === 0}
              aria-label="Export study package for external AI"
              onMouseEnter={() => setHoveredActionHint("Export study package for external AI")}
              onMouseLeave={() => setHoveredActionHint("")}
              onFocus={() => setHoveredActionHint("Export study package for external AI")}
              onBlur={() => setHoveredActionHint("")}
            >
              <DownloadIcon size={17} />
              <span className="icon-action-tooltip">Export study package for external AI</span>
            </button>

            <button
              type="button"
              className="icon-action-btn"
              onClick={() => openComposer("json")}
              aria-label="Import your AI-generated results"
              onMouseEnter={() => setHoveredActionHint("Import your AI-generated results")}
              onMouseLeave={() => setHoveredActionHint("")}
              onFocus={() => setHoveredActionHint("Import your AI-generated results")}
              onBlur={() => setHoveredActionHint("")}
            >
              <FileInputIcon size={17} />
              <span className="icon-action-tooltip">Import your AI-generated results</span>
            </button>

            <button
              type="button"
              className={`icon-action-btn ${copyState === "copied" ? "copy-success" : ""} ${
                copyState === "error" ? "copy-failure" : ""
              }`}
              disabled={copyState === "copying"}
              onClick={() => copy(aiPrompt, "AI prompt")}
              aria-label={
                copyState === "copying"
                  ? "Copying prompt"
                  : copyState === "copied"
                  ? "Copied!"
                  : copyState === "error"
                  ? "Copy failed"
                  : "Copy prompt"
              }
              onMouseEnter={() => setHoveredActionHint("Copy the AI prompt")}
              onMouseLeave={() => setHoveredActionHint("")}
              onFocus={() => setHoveredActionHint("Copy the AI prompt")}
              onBlur={() => setHoveredActionHint("")}
            >
              <CopyIcon size={17} />
              <span className="icon-action-tooltip">
                {copyState === "copied" ? "Copied!" : copyState === "error" ? "Copy failed" : "Copy the AI prompt"}
              </span>
            </button>
          </div>

          <p className="action-hint-caption" aria-live="polite">
            {hoveredActionHint || "Secondary actions revealed through interaction"}
          </p>

          {copyError && (
            <p className="inline-error" role="alert">
              {copyError}
            </p>
          )}
          {manualCopy && (
            <textarea
              className="manual-copy-field"
              aria-label="Select and copy the prompt"
              readOnly
              value={aiPrompt}
              onFocus={(event) => event.currentTarget.select()}
              onClick={(event) => event.currentTarget.select()}
            />
          )}
        </div>

        {isComposerOpen && (
          <div className="composer-drawer">
            <div className="import-panel">
              <div
                className="composer-tabs"
                role="tablist"
                aria-label="Study material mode"
                data-active={composerMode}
              >
                <span className="composer-tab-pill" aria-hidden="true" />
                <button
                  type="button"
                  role="tab"
                  aria-selected={composerMode === "upload"}
                  className={`composer-tab ${composerMode === "upload" ? "active" : ""}`}
                  onClick={() => setComposerMode("upload")}
                >
                  Upload &amp; Generate
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={composerMode === "json"}
                  className={`composer-tab ${composerMode === "json" ? "active" : ""}`}
                  onClick={() => setComposerMode("json")}
                >
                  Paste / Import JSON
                </button>
              </div>

              {composerMode === "upload" ? (
                <>
                  <div
                    className={`upload-zone ${dragActive ? "drag-active" : ""}`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragActive(true);
                    }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragActive(false);
                      if (e.dataTransfer.files?.length) {
                        handleFiles(e.dataTransfer.files);
                      }
                    }}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <div className="upload-zone-inner">
                      <span className="upload-icon">
                        <UploadIcon size={20} />
                      </span>
                      <span className="upload-title">Drop PDF or TXT study materials here, or click to browse</span>
                      <span className="upload-hint">Textbooks, lecture notes, past papers, or CATs (up to 50 MB)</span>
                    </div>
                  </div>

                  {uploadedFiles.length > 0 && (
                    <div className="uploaded-files-list">
                      {uploadedFiles.map((item) => (
                        <div key={item.id} className="file-item">
                          <div className="file-info">
                            <span className={`doc-badge badge-${item.detectedType}`}>
                              {item.detectedType === "past_paper"
                                ? "Past Paper"
                                : item.detectedType === "cat"
                                ? "CAT / Assignment"
                                : item.detectedType === "textbook"
                                ? "Textbook"
                                : item.detectedType === "lecture_notes"
                                ? "Notes"
                                : "Reference"}
                            </span>
                            <span className="file-name" title={item.name}>
                              {item.name}
                            </span>
                            <span className="file-size">({formatBytes(item.size)})</span>
                          </div>
                          <button
                            type="button"
                            className="file-remove"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeFile(item.id);
                            }}
                            title="Remove file"
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="quiz-config-grid">
                    <div className="config-group">
                      <label className="field-label" htmlFor="question-count">
                        Number of questions
                      </label>
                      <select
                        id="question-count"
                        disabled={isGenerating}
                        value={questionCount}
                        onChange={(e) => setQuestionCount(Number(e.target.value))}
                      >
                        <option value={5}>5 questions</option>
                        <option value={10}>10 questions</option>
                        <option value={15}>15 questions</option>
                        <option value={20}>20 questions</option>
                        <option value={30}>30 questions</option>
                      </select>
                    </div>

                    <div className="config-group">
                      <label className="field-label" htmlFor="difficulty-select">
                        Difficulty level
                      </label>
                      <select
                        id="difficulty-select"
                        disabled={isGenerating}
                        value={difficulty}
                        onChange={(e) => setDifficulty(e.target.value as "mixed" | "easy" | "medium" | "hard")}
                      >
                        <option value="mixed">Mixed (Balanced)</option>
                        <option value="easy">Foundational (Easy)</option>
                        <option value="medium">Standard (Medium)</option>
                        <option value="hard">Advanced (Hard)</option>
                      </select>
                    </div>

                    <div className="config-group" style={{ gridColumn: "1 / -1" }}>
                      <label className="field-label" htmlFor="study-focus">
                        Optional topic or chapter focus
                      </label>
                      <input
                        id="study-focus"
                        disabled={isGenerating}
                        value={focus}
                        onChange={(e) => setFocus(e.target.value)}
                        placeholder="e.g. Chapters 2–3, AC Fundamentals, or Phasors"
                      />
                    </div>
                  </div>

                  {isGenerating && (
                    <div className="generation-banner" role="status">
                      <span className="pulse-spinner" />
                      <div className="generation-status-text">
                        <strong>Generating your interactive quiz...</strong>
                        <p>{generationMessage || "Analyzing uploaded material..."}</p>
                      </div>
                    </div>
                  )}

                  <div className="import-actions" style={{ marginTop: "18px" }}>
                    <button
                      type="button"
                      className="button-primary"
                      onClick={triggerAiGeneration}
                      disabled={isGenerating || uploadedFiles.length === 0}
                    >
                      {isGenerating ? "Analyzing & Generating…" : "Generate Questions"} <span>→</span>
                    </button>
                    <button
                      type="button"
                      className="button-secondary"
                      onClick={handleExportExternalPackage}
                      disabled={isExportingZip || uploadedFiles.length === 0}
                    >
                      {isExportingZip ? "Packaging…" : "Export for External AI"}
                    </button>
                    <button
                      type="button"
                      className="button-secondary"
                      onClick={() => setComposerMode("json")}
                    >
                      Import AI Results
                    </button>
                  </div>
                </>
              ) : (
                <div className="secondary-import-content" style={{ marginTop: 0 }}>
                  <label className="field-label" htmlFor="quiz-json">
                    Paste the AI’s JSON here
                  </label>
                  <textarea
                    id="quiz-json"
                    spellCheck={false}
                    placeholder={'{\n  "title": "Biology: Cell structure",\n  "questions": [...]\n}'}
                    value={jsonText}
                    onChange={(e) => setJsonText(e.target.value)}
                  />
                  <div className="import-actions">
                    <label className="button-secondary file-picker">
                      Choose a .json file
                      <input type="file" accept=".json,application/json" onChange={onFile} />
                    </label>
                    <label className="button-secondary file-picker">
                      Open session JSON
                      <input type="file" accept=".json,application/json" onChange={onSessionFile} />
                    </label>
                    <button
                      className="button-primary"
                      onClick={() => loadJson(jsonText)}
                      disabled={!jsonText.trim()}
                    >
                      Start quiz <span>→</span>
                    </button>
                    <button
                      className="button-secondary"
                      onClick={() => createSessionFromJson(jsonText)}
                      disabled={!jsonText.trim()}
                    >
                      Create shareable session
                    </button>
                    <button
                      type="button"
                      className="button-secondary"
                      onClick={() => {
                        setIsImportModalOpen(true);
                        if (jsonText.trim() && !importInputText) {
                          setImportInputText(jsonText);
                        }
                      }}
                    >
                      Validate &amp; Preview
                    </button>
                    <button
                      className="text-button inline"
                      onClick={() => {
                        const raw = JSON.stringify(exampleQuiz, null, 2);
                        setJsonText(raw);
                        loadJson(raw);
                      }}
                    >
                      Try an example
                    </button>
                  </div>
                  {sessionFileError && (
                    <p className="inline-error" role="alert">
                      {sessionFileError}
                    </p>
                  )}

                  <details className="format-details">
                    <summary>View the required JSON format</summary>
                    <pre>{JSON.stringify(exampleQuiz, null, 2)}</pre>
                  </details>
                </div>
              )}

              {error && (
                <div className="fallback-banner" role="alert">
                  <div className="fallback-header">
                    <span className="fallback-icon">⚠️</span>
                    <div>
                      <strong>Automatic generation is temporarily unavailable</strong>
                      <p>{error}</p>
                    </div>
                  </div>
                  <div className="fallback-actions">
                    <button
                      type="button"
                      className="button-primary"
                      onClick={triggerAiGeneration}
                      disabled={isGenerating || uploadedFiles.length === 0}
                    >
                      Retry Automatic Generation <span>↻</span>
                    </button>
                    <button
                      type="button"
                      className="button-dark"
                      onClick={handleExportExternalPackage}
                      disabled={isExportingZip || uploadedFiles.length === 0}
                    >
                      {isExportingZip ? "Packaging…" : "Export for External AI (.zip)"}
                    </button>
                    <button
                      type="button"
                      className="button-secondary"
                      onClick={() => {
                        setIsImportModalOpen(true);
                        if (jsonText.trim() && !importInputText) {
                          setImportInputText(jsonText);
                        }
                      }}
                    >
                      Import AI Results
                    </button>
                  </div>
                </div>
              )}
              {notice && (
                <p className="inline-notice" role="status">
                  {notice}
                </p>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Import AI Results Modal Dialog */}
      {isImportModalOpen && (
        <div
          className="modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsImportModalOpen(false);
          }          }
        >
          <div className="modal-card" ref={modalRef} tabIndex={-1}>
            <div className="modal-header">
              <h2 id="import-modal-title">Import External AI Results</h2>
              <button
                type="button"
                className="modal-close-button"
                onClick={() => setIsImportModalOpen(false)}
                aria-label="Close import dialog"
              >
                ✕
              </button>
            </div>

            <p className="modal-intro">
              Upload or paste the JSON quiz produced by ChatGPT, Claude, Gemini, DeepSeek, or another model.
              Recall Lab will validate all questions, options, and explanations before loading.
            </p>

            <div style={{ marginBottom: "14px" }}>
              <label className="field-label" htmlFor="import-ai-textarea">
                Paste JSON Quiz Output
              </label>
              <textarea
                id="import-ai-textarea"
                className="modal-textarea"
                spellCheck={false}
                placeholder={'{\n  "title": "Study Quiz",\n  "questions": [\n    {\n      "id": "q1",\n      "question": "...",\n      "options": { "A": "...", "B": "...", "C": "...", "D": "..." },\n      "correct_answer": "A",\n      "topic_reference": "...",\n      "explanation": "..."\n    }\n  ]\n}'}
                value={importInputText}
                onChange={(e) => {
                  setImportInputText(e.target.value);
                  setImportConfirmOverwrite(false);
                }}
              />
            </div>

            <div className="import-actions" style={{ marginBottom: "16px" }}>
              <label className="button-secondary file-picker">
                Choose .json file
                <input type="file" accept=".json,application/json" onChange={handleImportFile} />
              </label>
              <button
                type="button"
                className="button-primary"
                onClick={handleValidateImport}
                disabled={!importInputText.trim()}
              >
                Validate & Preview
              </button>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  const exampleStr = JSON.stringify(exampleQuiz, null, 2);
                  setImportInputText(exampleStr);
                  setImportResult(validateExternalAiJson(exampleStr));
                  setImportConfirmOverwrite(false);
                }}
              >
                Load Sample Template
              </button>
            </div>

            {/* Validation Errors List */}
            {importResult && !importResult.success && importResult.errors.length > 0 && (
              <div className="validation-error-list" role="alert">
                <strong>Validation Issues Detected ({importResult.errors.length}):</strong>
                <ul>
                  {importResult.errors.map((err, idx) => (
                    <li key={idx}>{err}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Validation Success & Preview Card */}
            {importResult?.success && importResult.preview && (
              <div className="import-preview-box">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong style={{ fontSize: "14px", color: "var(--ink)" }}>
                    ✓ {importResult.preview.title}
                  </strong>
                  <span className="stat-pill">{importResult.preview.questionCount} Questions</span>
                </div>

                {importResult.preview.summary && (
                  <p style={{ fontSize: "11px", color: "var(--muted)", margin: "8px 0" }}>
                    {importResult.preview.summary}
                  </p>
                )}

                <div className="preview-stats">
                  {importResult.preview.difficulties.easy > 0 && (
                    <span className="stat-pill">Easy: {importResult.preview.difficulties.easy}</span>
                  )}
                  {importResult.preview.difficulties.medium > 0 && (
                    <span className="stat-pill">Medium: {importResult.preview.difficulties.medium}</span>
                  )}
                  {importResult.preview.difficulties.hard > 0 && (
                    <span className="stat-pill">Hard: {importResult.preview.difficulties.hard}</span>
                  )}
                </div>

                <div style={{ marginTop: "10px" }}>
                  <span className="field-label">Detected Topics:</span>
                  <div className="preview-topics-list">
                    {importResult.preview.topics.slice(0, 8).map((t, idx) => (
                      <span key={idx} className="topic-tag">
                        {t}
                      </span>
                    ))}
                  </div>
                </div>

                <div style={{ marginTop: "14px" }}>
                  <span className="field-label">Sample Questions Preview:</span>
                  {importResult.preview.sampleQuestions.map((sq, idx) => (
                    <div key={idx} className="sample-q-box">
                      <div className="sample-q-stem">
                        {idx + 1}. {sq.question}
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px", fontSize: "10px" }}>
                        <div>A: {sq.options.A}</div>
                        <div>B: {sq.options.B}</div>
                        <div>C: {sq.options.C}</div>
                        <div>D: {sq.options.D}</div>
                      </div>
                      <div className="sample-q-ans">Correct: Option {sq.correct_answer}</div>
                      <div className="sample-q-exp">{sq.explanation}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Overwrite Confirmation Warning */}
            {importConfirmOverwrite && (
              <div className="validation-error-list" style={{ background: "var(--warn-soft)", borderColor: "var(--warn)" }}>
                <strong style={{ color: "var(--warn)" }}>Warning: Active Quiz in Progress</strong>
                <p style={{ margin: "4px 0 0", fontSize: "11px", color: "var(--ink-secondary)" }}>
                  An active quiz with submitted answers is currently open. Importing this study set will replace your current attempt. Are you sure you want to proceed?
                </p>
              </div>
            )}

            {/* Modal Bottom Actions */}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "18px" }}>
              <button
                type="button"
                className="button-secondary"
                onClick={() => setIsImportModalOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="button-primary"
                onClick={handleConfirmImport}
                disabled={!importResult?.success}
              >
                {importConfirmOverwrite ? "Yes, Confirm Overwrite & Start Quiz" : "Confirm & Start Quiz"} <span>→</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <footer className="app-footer">
        <span>Recall Lab</span>
        <span className="footer-note">Answers stay in this browser</span>
      </footer>
    </main>
  );
}

function Results({
  quiz,
  attempts,
  score,
  topicStats,
  report,
  exportQuiz,
  exportReport,
  session,
  completedAt,
  completedLocal,
  reportCopyState,
  reportCopyError,
  onNew,
  onCopyReport,
  onRestart,
  topbar,
}: {
  quiz: QuizFile;
  attempts: Record<string, Attempt>;
  score: number;
  topicStats: { topic: string; total: number; missed: number }[];
  report: string;
  exportQuiz: (format: ExportFormat) => Promise<ExportFile>;
  exportReport: (format: ExportFormat) => Promise<ExportFile>;
  session: StudySession | null;
  completedAt: string | null;
  completedLocal: string | null;
  reportCopyState: "idle" | "copied" | "error";
  reportCopyError: string;
  onNew: () => void;
  onCopyReport: () => void;
  onRestart?: () => void;
  topbar: React.ReactNode;
}) {
  const percentage = Math.round((score / quiz.questions.length) * 100);
  return (
    <main className="app-shell">
      {topbar}
      <section className="results-page">
        <div className="results-header">
          <span className="eyebrow">Session complete · {quiz.title}</span>
          <div className="score-row">
            <div>
              <h1>
                {percentage}
                <sup>%</sup>
              </h1>
              <p>
                {score} of {quiz.questions.length} answers correct
              </p>
            </div>
            <div
              className="score-ring"
              style={{ "--score": `${percentage}%`, "--score-n": percentage } as React.CSSProperties}
            >
              <span>
                {score}
                <small>/{quiz.questions.length}</small>
              </span>
            </div>
          </div>
          {session && (
            <p className="report-hint">
              Created {session.created_local} · Attempt completed {completedLocal ?? completedAt ?? "time unavailable"}
            </p>
          )}
          <div className="result-actions">
            <button className="button-primary" onClick={onCopyReport}>
              {reportCopyState === "copied"
                ? "Report copied!"
                : reportCopyState === "error"
                ? "Copy failed"
                : "Copy study report"}{" "}
              <span>↗</span>
            </button>
            <ExportMenu
              label="Download study report"
              options={REPORT_EXPORT_FORMATS}
              build={exportReport}
              heading="Download report"
            />
            <ExportMenu
              label="Download questions & answers"
              options={QUIZ_EXPORT_FORMATS}
              build={exportQuiz}
              heading="Download quiz"
              align="end"
            />
            {onRestart && (
              <button className="button-secondary" onClick={onRestart}>
                Restart quiz
              </button>
            )}
          </div>
          {reportCopyError && (
            <p className="inline-error" role="alert">
              {reportCopyError}
            </p>
          )}
        </div>

        <section className="focus-section">
          <div className="section-heading">
            <div>
              <span className="eyebrow">Your review map</span>
              <h2>Where to focus next</h2>
            </div>
          </div>
          <div className="topic-list">
            {topicStats.map((topic, topicIndex) => (
              <article className="topic-row spotlight" key={topic.topic}>
                <div className="topic-name">
                  <span className={`topic-indicator ${topic.missed ? "needs-work" : "mastered"}`} />
                  <div>
                    <strong>{topic.topic}</strong>
                    <small>
                      {topic.missed
                        ? `${topic.missed} to revisit · ${topic.total} question${topic.total === 1 ? "" : "s"}`
                        : `All ${topic.total} correct`}
                    </small>
                  </div>
                </div>
                <div className="topic-meter">
                  <span
                    style={{
                      width: `${topic.total ? ((topic.total - topic.missed) / topic.total) * 100 : 100}%`,
                      animationDelay: `${Math.min(topicIndex, 8) * 50}ms`,
                    }}
                  />
                </div>
              </article>
            ))}
          </div>
          <p className="report-hint">
            The report includes each response and explanation. Send it to your AI for a tailored chapter-by-chapter study plan.
          </p>
        </section>

        <section className="review-section">
          <div className="section-heading">
            <div>
              <span className="eyebrow">Look back</span>
              <h2>Questions and explanations</h2>
            </div>
          </div>
          <div className="review-list">
            {quiz.questions.map((q, i) => {
              const attempt = attempts[q.id];
              return (
                <article
                  className="review-item spotlight"
                  key={q.id}
                  style={{ animationDelay: `${Math.min(i, 8) * 45}ms` }}
                >
                  <div className="review-number">{String(i + 1).padStart(2, "0")}</div>
                  <div className="review-content">
                    <div className="question-meta">
                      {q.question_source && (
                        <span className={`source-badge source-${q.question_source}`}>
                          {q.question_source === "extracted" ? "Past Paper" : q.question_source === "adapted" ? "Adapted Exam" : "AI Generated"}
                        </span>
                      )}
                      {q.chapter && <span>{q.chapter}</span>}
                      <span>{q.topic_reference}</span>
                      {q.source_reference && <span>{q.source_reference}</span>}
                    </div>
                    <h3>{q.question}</h3>
                    <p className={attempt.correct ? "review-answer right-text" : "review-answer wrong-text"}>
                      Your answer: {attempt.selected}. {q.options[attempt.selected]} ·{" "}
                      {attempt.correct ? "Correct" : `Correct answer: ${q.correct_answer}. ${q.options[q.correct_answer]}`}
                    </p>
                    <p className="review-explanation">{q.explanation}</p>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <div className="end-actions">
          <button className="text-button" onClick={onNew}>
            ← {session ? "Back to study session" : "Start a new session"}
          </button>
          <span>
            {session ? "Your attempt is private to this browser." : "This session isn’t saved. Download anything you want to keep."}
          </span>
        </div>
      </section>
    </main>
  );
}
