import type { ExportBlock } from "./document";
import { blocksToMarkdown, blocksToPlainText } from "./markdown";

export type { ExportBlock, ExportOption } from "./document";
export { buildQuizDocument, buildTextDocument, correctKeysOf } from "./document";
export { blocksToMarkdown, blocksToPlainText } from "./markdown";

export type ExportFormat = "md" | "txt" | "docx" | "pdf";

export type ExportFile = {
  blob: Blob;
  filename: string;
};

export const EXPORT_SPECS: Record<ExportFormat, { extension: string; mime: string }> = {
  md: { extension: "md", mime: "text/markdown;charset=utf-8" },
  txt: { extension: "txt", mime: "text/plain;charset=utf-8" },
  docx: {
    extension: "docx",
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  },
  pdf: { extension: "pdf", mime: "application/pdf" },
};

/** `Digital Electronics` → `Digital-Electronics`, without invalid characters. */
export function exportTitleWords(title: string, fallback = "Study-Quiz"): string {
  const words = title
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 12)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1));
  return words.length ? words.join("-").slice(0, 80) : fallback;
}

export function exportFilename(title: string, suffix: string, format: ExportFormat): string {
  const suffixWords = exportTitleWords(suffix, "Export");
  return `Recall-Lab-${exportTitleWords(title)}-${suffixWords}.${EXPORT_SPECS[format].extension}`;
}

export async function buildExportFile(input: {
  blocks: ExportBlock[];
  format: ExportFormat;
  accent: string;
  title: string;
  suffix?: string;
  /** Exact plain-text body for the `.txt` format, when one already exists. */
  plainText?: string;
}): Promise<ExportFile> {
  const { blocks, format, accent, title, suffix = "Quiz", plainText } = input;
  const filename = exportFilename(title, suffix, format);

  if (format === "docx") {
    const { buildDocxBlob } = await import("./docx");
    return { blob: await buildDocxBlob(blocks, { accent, title }), filename };
  }

  if (format === "pdf") {
    const { buildPdfBlob } = await import("./pdf");
    return { blob: await buildPdfBlob(blocks, { accent, title }), filename };
  }

  const text = format === "txt" ? (plainText ?? blocksToPlainText(blocks)) : blocksToMarkdown(blocks);
  return { blob: new Blob([text], { type: EXPORT_SPECS[format].mime }), filename };
}
