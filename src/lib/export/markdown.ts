import type { ExportBlock } from "./document";

function answerLine(block: Extract<ExportBlock, { kind: "question" }>): string {
  const answers = block.options
    .filter((option) => block.correctKeys.includes(option.key))
    .map((option) => `${option.key}. ${option.text}`);
  return answers.length ? answers.join("\n\n") : "_No answer recorded._";
}

export function blocksToMarkdown(blocks: ExportBlock[]): string {
  const sections: string[] = [];
  let firstQuestion = true;

  for (const block of blocks) {
    switch (block.kind) {
      case "title":
        sections.push(`# ${block.text}`);
        break;
      case "meta":
        sections.push(`_${block.text}_`);
        break;
      case "heading":
        sections.push(`## ${block.text}`);
        break;
      case "paragraph":
        sections.push(block.text);
        break;
      case "question": {
        const parts: string[] = [];
        parts.push(`**Question ${block.number}**`);
        if (block.meta.length) parts.push(block.meta.join(" · "));
        parts.push(block.prompt);
        parts.push("**Options**");
        parts.push(
          block.options
            .map((option) => {
              const mark = option.correct ? " **← Correct**" : "";
              const note = option.explanation ? `\n   _${option.explanation}_` : "";
              return `- **${option.key}.** ${option.text}${mark}${note}`;
            })
            .join("\n")
        );
        parts.push(block.correctKeys.length > 1 ? "**Answers**" : "**Answer**");
        parts.push(answerLine(block));
        if (block.explanation) {
          parts.push("**Explanation**");
          parts.push(block.explanation);
        }
        if (!firstQuestion) sections.push("---");
        firstQuestion = false;
        sections.push(parts.join("\n\n"));
        break;
      }
    }
  }

  return `${sections.join("\n\n")}\n`;
}

export function blocksToPlainText(blocks: ExportBlock[]): string {
  const lines: string[] = [];
  for (const block of blocks) {
    switch (block.kind) {
      case "title":
        lines.push(block.text.toUpperCase(), "=".repeat(Math.min(block.text.length, 60)), "");
        break;
      case "meta":
        lines.push(block.text, "");
        break;
      case "heading":
        lines.push(block.text, "-".repeat(Math.min(block.text.length, 60)), "");
        break;
      case "paragraph":
        lines.push(block.text, "");
        break;
      case "question": {
        lines.push(`Question ${block.number}`);
        if (block.meta.length) lines.push(block.meta.join(" · "));
        lines.push(block.prompt, "");
        for (const option of block.options) {
          lines.push(`   ${option.key}. ${option.text}${option.correct ? "  (correct)" : ""}`);
          if (option.explanation) lines.push(`      ${option.explanation}`);
        }
        lines.push("", `Answer: ${block.correctKeys.join(", ") || "not recorded"}`);
        if (block.explanation) lines.push("", `Explanation: ${block.explanation}`);
        lines.push("", "-".repeat(60), "");
        break;
      }
    }
  }
  return `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}\n`;
}
