import type { ExportBlock } from "./document";

/**
 * Genuine PDF generated with pdfmake (bundled Roboto, real pagination).
 * Each question is one table row marked `dontBreakRows`, so a question and its
 * answer choices are never split across a page boundary.
 */

type Content = Record<string, unknown>;

function hexColor(value: string, fallback: string): string {
  const cleaned = value.replace("#", "").trim().toUpperCase();
  return /^[0-9A-F]{6}$/.test(cleaned) ? cleaned : fallback;
}

type PdfDocumentLike = {
  /** pdfmake 0.3 returns a promise; older builds take a callback. */
  getBuffer: () => Promise<Uint8Array> | void;
  getBlob: (callback: (blob: Blob) => void) => void;
};

type PdfMakeLike = {
  vfs?: Record<string, string>;
  addVirtualFileSystem?: (vfs: Record<string, string>) => void;
  createPdf: (definition: Record<string, unknown>) => PdfDocumentLike;
};

type FontsModuleLike = {
  default?: { pdfMake?: { vfs?: Record<string, string> }; vfs?: Record<string, string> };
  pdfMake?: { vfs?: Record<string, string> };
  vfs?: Record<string, string>;
};

export async function buildPdfBlob(
  blocks: ExportBlock[],
  options: { accent: string; title: string }
): Promise<Blob> {
  const pdfMakeModule = (await import("pdfmake/build/pdfmake")) as unknown as {
    default?: PdfMakeLike;
  } & PdfMakeLike;
  const fontsModule = (await import("pdfmake/build/vfs_fonts")) as unknown as FontsModuleLike;

  const pdfMake: PdfMakeLike = pdfMakeModule.default ?? pdfMakeModule;
  const vfs =
    fontsModule.default?.pdfMake?.vfs ?? fontsModule.default?.vfs ?? fontsModule.pdfMake?.vfs ?? fontsModule.vfs;
  if (vfs) {
    if (typeof pdfMake.addVirtualFileSystem === "function") pdfMake.addVirtualFileSystem(vfs);
    else pdfMake.vfs = vfs;
  }

  const accent = hexColor(options.accent, "B4552D");
  const ink = "#1F2430";
  const muted = "#6F7683";
  const content: Content[] = [];
  let sawTitle = false;

  for (const block of blocks) {
    switch (block.kind) {
      case "title":
        sawTitle = true;
        content.push({
          text: block.text,
          fontSize: 21,
          bold: true,
          color: ink,
          margin: [0, 0, 0, 4],
        });
        break;
      case "meta":
        content.push({
          text: block.text,
          fontSize: 9,
          color: muted,
          margin: [0, sawTitle ? 0 : 0, 0, 20],
        });
        break;
      case "heading":
        content.push({
          text: block.text,
          fontSize: 12.5,
          bold: true,
          color: accent,
          margin: [0, 16, 0, 6],
        });
        break;
      case "paragraph":
        content.push({
          text: block.text,
          fontSize: 10.5,
          color: ink,
          lineHeight: 1.4,
          margin: [0, 0, 0, 8],
        });
        break;
      case "question": {
        const stack: Content[] = [
          {
            text: `Question ${block.number}`,
            fontSize: 11,
            bold: true,
            color: accent,
            margin: [0, 0, 0, 3],
          },
        ];
        if (block.meta.length) {
          stack.push({
            text: block.meta.join(" · "),
            fontSize: 8.5,
            color: muted,
            margin: [0, 0, 0, 5],
          });
        }
        stack.push({
          text: block.prompt,
          fontSize: 11,
          bold: true,
          color: ink,
          lineHeight: 1.35,
          margin: [0, 0, 0, 6],
        });
        for (const option of block.options) {
          stack.push({
            text: [
              { text: `${option.key}. `, bold: true, color: option.correct ? accent : muted },
              { text: option.text, color: option.correct ? accent : ink, bold: option.correct },
              ...(option.correct ? [{ text: "  (correct)", fontSize: 8, color: accent }] : []),
            ],
            fontSize: 10.5,
            lineHeight: 1.35,
            margin: [12, 0, 0, 3],
          });
          if (option.explanation) {
            stack.push({
              text: option.explanation,
              fontSize: 8.5,
              italics: true,
              color: muted,
              margin: [24, 0, 0, 3],
            });
          }
        }
        if (block.correctKeys.length) {
          const answer = block.options
            .filter((option) => block.correctKeys.includes(option.key))
            .map((option) => `${option.key}. ${option.text}`)
            .join("\n");
          stack.push({
            text: [
              {
                text: block.correctKeys.length > 1 ? "Answers: " : "Answer: ",
                bold: true,
                color: accent,
              },
              { text: answer, bold: true, color: ink },
            ],
            fontSize: 10.5,
            lineHeight: 1.35,
            margin: [0, 8, 0, 2],
          });
        }
        if (block.explanation) {
          stack.push({
            text: [
              { text: "Explanation: ", bold: true, color: muted },
              { text: block.explanation, italics: true, color: "#4B5563" },
            ],
            fontSize: 9.5,
            lineHeight: 1.35,
            margin: [0, 4, 0, 0],
          });
        }
        content.push({
          table: { widths: ["*"], body: [[{ stack, margin: [0, 0, 0, 0] }]] },
          layout: "noBorders",
          dontBreakRows: true,
          margin: [0, 0, 0, 16],
        });
        break;
      }
    }
  }

  const definition: Record<string, unknown> = {
    info: { title: options.title, creator: "Recall Lab" },
    pageSize: "A4",
    pageMargins: [46, 48, 46, 52],
    defaultStyle: { fontSize: 10.5, color: ink, lineHeight: 1.35 },
    footer: (currentPage: number, pageCount: number) => ({
      columns: [
        { text: options.title, fontSize: 7.5, color: "#9CA3AF", alignment: "left" },
        {
          text: `Page ${currentPage} of ${pageCount}`,
          fontSize: 7.5,
          color: "#9CA3AF",
          alignment: "right",
        },
      ],
      margin: [46, 14, 46, 0],
    }),
    content,
  };

  try {
    const pdf = pdfMake.createPdf(definition);
    const buffer = await pdf.getBuffer();
    if (buffer) {
      const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer as unknown as ArrayBuffer);
      return new Blob([bytes as unknown as BlobPart], { type: "application/pdf" });
    }
    return await new Promise<Blob>((resolve, reject) => {
      try {
        pdf.getBlob((blob) => {
          if (!blob) reject(new Error("The PDF generator returned an empty file."));
          else resolve(new Blob([blob], { type: "application/pdf" }));
        });
      } catch (error) {
        reject(error instanceof Error ? error : new Error("The PDF could not be generated."));
      }
    });
  } catch (error) {
    throw error instanceof Error ? error : new Error("The PDF could not be generated.");
  }
}
