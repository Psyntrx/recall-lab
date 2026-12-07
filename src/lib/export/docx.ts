import type { ExportBlock } from "./document";

/**
 * Genuine, editable Word document generated from the shared document model.
 * The library is imported on demand so it never enters the initial bundle.
 */

type RunOptions = {
  size?: number;
  color?: string;
  bold?: boolean;
  italics?: boolean;
};

function hexColor(value: string, fallback: string): string {
  const cleaned = value.replace("#", "").trim().toUpperCase();
  return /^[0-9A-F]{6}$/.test(cleaned) ? cleaned : fallback;
}

export async function buildDocxBlob(
  blocks: ExportBlock[],
  options: { accent: string; title: string }
): Promise<Blob> {
  const docx = await import("docx");
  const { AlignmentType, BorderStyle, Document, Footer, PageNumber, Packer, Paragraph, TextRun } = docx;

  const accent = hexColor(options.accent, "B4552D");
  const ink = "1F2430";
  const muted = "6F7683";

  const runs = (text: string, runOptions: RunOptions): InstanceType<typeof TextRun>[] =>
    text.split(/\r?\n/).map(
      (line, index) =>
        new TextRun({
          text: line,
          ...runOptions,
          ...(index > 0 ? { break: 1 } : {}),
        })
    );

  const children: InstanceType<typeof Paragraph>[] = [];

  for (const block of blocks) {
    switch (block.kind) {
      case "title":
        children.push(
          new Paragraph({
            spacing: { after: 80 },
            keepNext: true,
            children: runs(block.text, { size: 48, bold: true, color: ink }),
          })
        );
        break;
      case "meta":
        children.push(
          new Paragraph({
            spacing: { after: 280 },
            border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "E3E6EB", space: 10 } },
            children: runs(block.text, { size: 18, color: muted }),
          })
        );
        break;
      case "heading":
        children.push(
          new Paragraph({
            spacing: { before: 320, after: 120 },
            keepNext: true,
            outlineLevel: 0,
            children: runs(block.text, { size: 26, bold: true, color: accent }),
          })
        );
        break;
      case "paragraph":
        children.push(
          new Paragraph({
            spacing: { after: 140 },
            keepLines: true,
            children: runs(block.text, { size: 21, color: ink }),
          })
        );
        break;
      case "question": {
        children.push(
          new Paragraph({
            spacing: { before: 320, after: 40 },
            keepNext: true,
            outlineLevel: 1,
            children: [
              new TextRun({ text: `Question ${block.number}`, bold: true, size: 24, color: accent }),
            ],
          })
        );
        if (block.meta.length) {
          children.push(
            new Paragraph({
              spacing: { after: 80 },
              keepNext: true,
              children: runs(block.meta.join(" · "), { size: 17, color: muted }),
            })
          );
        }
        children.push(
          new Paragraph({
            spacing: { after: 120 },
            keepNext: true,
            keepLines: true,
            children: runs(block.prompt, { size: 22, bold: true, color: ink }),
          })
        );
        for (const option of block.options) {
          children.push(
            new Paragraph({
              indent: { left: 360 },
              spacing: { after: 40 },
              keepNext: true,
              keepLines: true,
              children: [
                new TextRun({
                  text: `${option.key}.  `,
                  bold: true,
                  size: 21,
                  color: option.correct ? accent : muted,
                }),
                new TextRun({
                  text: option.text,
                  bold: option.correct,
                  size: 21,
                  color: option.correct ? accent : ink,
                }),
                ...(option.correct ? [new TextRun({ text: "  (correct)", size: 17, color: accent })] : []),
              ],
            })
          );
          if (option.explanation) {
            children.push(
              new Paragraph({
                indent: { left: 640 },
                spacing: { after: 60 },
                keepNext: true,
                keepLines: true,
                children: runs(option.explanation, { size: 18, italics: true, color: muted }),
              })
            );
          }
        }
        if (block.correctKeys.length) {
          const answer = block.options
            .filter((option) => block.correctKeys.includes(option.key))
            .map((option) => `${option.key}. ${option.text}`)
            .join("\n");
          children.push(
            new Paragraph({
              spacing: { before: 100, after: block.explanation ? 60 : 240 },
              keepNext: Boolean(block.explanation),
              keepLines: true,
              children: [
                new TextRun({
                  text: block.correctKeys.length > 1 ? "Answers: " : "Answer: ",
                  bold: true,
                  size: 21,
                  color: accent,
                }),
                ...runs(answer, { size: 21, bold: true, color: ink }),
              ],
            })
          );
        }
        if (block.explanation) {
          children.push(
            new Paragraph({
              spacing: { after: 240 },
              keepLines: true,
              children: [
                new TextRun({ text: "Explanation: ", bold: true, size: 19, color: muted }),
                ...runs(block.explanation, { size: 19, italics: true, color: "4B5563" }),
              ],
            })
          );
        }
        break;
      }
    }
  }

  const document = new Document({
    creator: "Recall Lab",
    title: options.title,
    description: `${options.title} — study quiz`,
    styles: {
      default: {
        document: {
          run: { font: "Segoe UI", size: 21, color: ink },
          paragraph: { spacing: { line: 276, after: 120 } },
        },
      },
    },
    sections: [
      {
        properties: {
          page: { margin: { top: 900, right: 900, bottom: 900, left: 900 } },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    children: ["Page ", PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES],
                    size: 16,
                    color: "9CA3AF",
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  const buffer = await Packer.toBlob(document);
  return new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
}
