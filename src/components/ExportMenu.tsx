"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ExportFile, ExportFormat } from "@/lib/export";

export type ExportOptionSpec = {
  format: ExportFormat;
  label: string;
  hint: string;
};

type Props = {
  label: string;
  options: ExportOptionSpec[];
  build: (format: ExportFormat) => Promise<ExportFile>;
  className?: string;
  align?: "start" | "end";
  disabled?: boolean;
  /** Keeps the original visual label, e.g. `Download Q&A ↓`. */
  trailing?: string;
  heading?: string;
};

const EXT_LABEL: Record<ExportFormat, string> = {
  md: "MD",
  txt: "TXT",
  docx: "DOCX",
  pdf: "PDF",
};

function triggerDownload(file: ExportFile) {
  const url = URL.createObjectURL(file.blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = file.filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export default function ExportMenu({
  label,
  options,
  build,
  className = "button-secondary",
  align = "start",
  disabled = false,
  trailing,
  heading = "Download as",
}: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<ExportFormat | null>(null);
  const [error, setError] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function handlePointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const run = useCallback(
    async (format: ExportFormat) => {
      if (busy) return;
      setBusy(format);
      setError("");
      try {
        const file = await build(format);
        triggerDownload(file);
        setOpen(false);
      } catch (cause) {
        setError(
          cause instanceof Error && cause.message
            ? cause.message
            : "The download could not be prepared. Please try again."
        );
      } finally {
        setBusy(null);
      }
    },
    [build, busy]
  );

  return (
    <div className={`export-wrap ${align === "end" ? "export-wrap-end" : ""}`} ref={rootRef}>
      <button
        type="button"
        className={className}
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-busy={busy !== null}
        disabled={disabled}
      >
        {busy ? "Preparing…" : label}
        {busy ? <span className="export-spinner" aria-hidden="true" /> : <span>{trailing ?? "↓"}</span>}
      </button>

      {open && (
        <div className="export-menu" role="menu" aria-label={label}>
          <p className="export-menu-heading">{heading}</p>
          {options.map((option) => (
            <button
              key={option.format}
              type="button"
              role="menuitem"
              className="export-item"
              onClick={() => void run(option.format)}
              disabled={busy !== null}
            >
              <span className="export-ext" aria-hidden="true">
                {EXT_LABEL[option.format]}
              </span>
              <span className="export-item-text">
                <span className="export-item-label">
                  {busy === option.format ? "Generating…" : option.label}
                </span>
                <span className="export-item-hint">{option.hint}</span>
              </span>
              {busy === option.format && <span className="export-spinner" aria-hidden="true" />}
            </button>
          ))}
          {error && (
            <p className="export-error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
