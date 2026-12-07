/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import Home from "@/app/page";
import { AppearanceProvider, DEFAULT_ACCENT } from "@/components/Topbar";
import { makeQuestionPrompt } from "@/lib/quiz/prompt";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.cookie = "recall-lab-theme=; path=/; max-age=0";
  document.documentElement.removeAttribute("data-theme");
});

describe("quiz page workflow", () => {
  it("hydrates cleanly without mismatch when server and client share initialTheme dark", async () => {
    const ssrHtml = renderToString(
      <AppearanceProvider initialTheme="dark">
        <Home />
      </AppearanceProvider>
    );

    const container = document.createElement("div");
    container.innerHTML = ssrHtml;
    document.body.appendChild(container);

    const recoverableErrors: unknown[] = [];
    let root: ReturnType<typeof hydrateRoot> | null = null;
    await act(async () => {
      root = hydrateRoot(
        container,
        <AppearanceProvider initialTheme="dark">
          <Home />
        </AppearanceProvider>,
        {
          onRecoverableError: (err) => recoverableErrors.push(err),
        }
      );
    });

    expect(recoverableErrors).toHaveLength(0);
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");

    await act(async () => {
      root?.unmount();
    });
    container.remove();
  });

  it("copies the latest complete prompt and shows then clears success feedback", async () => {
    Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    vi.useFakeTimers();
    render(<Home />);
    fireEvent.click(screen.getByRole("button", { name: /add study material/i }));
    fireEvent.change(screen.getByLabelText("Number of questions"), { target: { value: "15" } });
    fireEvent.change(screen.getByLabelText("Optional topic or chapter focus"), { target: { value: "Thermodynamics" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /copy prompt/i }));
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenCalledTimes(1);
    const copiedPrompt = writeText.mock.calls[0][0] as string;
    expect(copiedPrompt).toBe(makeQuestionPrompt(15, "Thermodynamics"));
    expect(copiedPrompt.trim()).not.toBe("");
    expect(copiedPrompt).toContain("up to 15");
    expect(copiedPrompt).toContain("Thermodynamics");
    expect(screen.getByRole("button", { name: /copied!/i })).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(1900);
    });
    expect(screen.getByRole("button", { name: /copy prompt/i })).toBeTruthy();
    vi.useRealTimers();
  });

  it("shows a visible failure when clipboard writing rejects", async () => {
    Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error("Permission denied")) },
    });
    render(<Home />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /copy prompt/i }));
      await Promise.resolve();
    });
    expect(screen.getByRole("alert").textContent).toMatch(/permission denied/i);
    expect(screen.getByRole("button", { name: /copy failed/i })).toBeTruthy();
  });

  it("toggles expandable panel cleanly with plus button regardless of how it was opened", () => {
    render(<Home />);
    const plusBtn = screen.getByRole("button", { name: /add study material/i });

    // 1. Plus opens and closes
    expect(screen.queryByRole("tablist", { name: /study material mode/i })).toBeNull();
    fireEvent.click(plusBtn);
    expect(screen.getByRole("tablist", { name: /study material mode/i })).toBeTruthy();
    fireEvent.click(plusBtn);
    expect(screen.queryByRole("tablist", { name: /study material mode/i })).toBeNull();

    // 2. Open via Import AI Results icon -> opens JSON mode, then Plus closes it
    fireEvent.click(screen.getByRole("button", { name: /import your ai-generated results/i }));
    expect(screen.getByLabelText("Paste the AI’s JSON here")).toBeTruthy();
    fireEvent.click(plusBtn);
    expect(screen.queryByLabelText("Paste the AI’s JSON here")).toBeNull();

    // 3. Reopen via Plus -> opens normally; switch between modes
    fireEvent.click(plusBtn);
    expect(screen.getByLabelText("Paste the AI’s JSON here")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /upload & generate/i }));
    expect(screen.getByLabelText("Number of questions")).toBeTruthy();

    // 4. Open Upload via Upload icon -> stays open in Upload mode, then Plus closes it
    fireEvent.click(screen.getByRole("button", { name: /upload your study material/i }));
    expect(screen.getByLabelText("Number of questions")).toBeTruthy();
    fireEvent.click(plusBtn);
    expect(screen.queryByLabelText("Number of questions")).toBeNull();
  });

  it("shows minimalist landing actions, hover descriptions, disabled states, and plus-button disclosure", () => {
    render(<Home />);
    // Context-dependent actions disabled when no material is uploaded
    expect((screen.getByRole("button", { name: /generate questions from your material/i }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /export study package for external ai/i }) as HTMLButtonElement).disabled).toBe(true);

    // Hovering icon updates live description
    fireEvent.mouseEnter(screen.getByRole("button", { name: /upload your study material/i }));
    expect(screen.getByText("Upload your study material", { selector: ".action-hint-caption" })).toBeTruthy();

    // Plus button reveals import/config options
    expect(screen.queryByLabelText("Paste the AI’s JSON here")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /add study material/i }));
    fireEvent.click(screen.getByRole("tab", { name: /paste \/ import json/i }));
    expect(screen.getByLabelText("Paste the AI’s JSON here")).toBeTruthy();
  });

  it("renders four choices and scores a selected correct choice with immediate explanation", async () => {
    render(<Home />);
    const quiz = {
      title: "Two question sample",
      questions: [
        {
          id: "q1",
          question: "Which choice is correct?",
          options: { A: "Wrong one", B: "Wrong two", C: "Wrong three", D: "Correct option" },
          correct_answer: "D",
          topic_reference: "Topic",
          explanation: "The supplied notes support choice D.",
          source_reference: null,
        },
        {
          id: "q2",
          question: "Which option is also valid?",
          options: { A: "First", B: "Second", C: "Third", D: "Fourth" },
          correct_answer: "B",
          topic_reference: "Topic",
          explanation: "The notes support choice B.",
          source_reference: null,
        },
      ],
    };
    fireEvent.click(screen.getByRole("button", { name: /add study material/i }));
    fireEvent.click(screen.getByRole("tab", { name: /paste \/ import json/i }));
    fireEvent.change(screen.getByLabelText("Paste the AI’s JSON here"), { target: { value: JSON.stringify(quiz) } });
    fireEvent.click(screen.getByRole("button", { name: /start quiz/i }));
    for (const key of ["A", "B", "C", "D"]) expect(screen.getByText(key, { selector: ".answer-letter" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Correct option/i }));
    fireEvent.click(screen.getByRole("button", { name: /Check answer/i }));
    expect(screen.getByText(/That’s right/i)).toBeTruthy();
    expect(screen.getByText(/supplied notes support choice D/i)).toBeTruthy();
  });

  it("toggles between light and dark mode", () => {
    render(<Home />);
    const toggleBtn = screen.getByRole("button", { name: /switch to dark mode/i });
    fireEvent.click(toggleBtn);
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    const lightBtn = screen.getByRole("button", { name: /switch to light mode/i });
    fireEvent.click(lightBtn);
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
  });

  it("supports temporary refined and custom accent colours that reset on refresh", () => {
    const firstRender = render(<Home />);
    expect(document.documentElement.style.getPropertyValue("--accent")).toBe(DEFAULT_ACCENT);

    fireEvent.click(screen.getByRole("button", { name: /customize accent colour/i }));
    fireEvent.click(screen.getByRole("button", { name: /select soft violet accent/i }));
    expect(document.documentElement.style.getPropertyValue("--accent")).toBe("#8b5cf6");

    const customPicker = screen.getByLabelText("Custom accent colour") as HTMLInputElement;
    fireEvent.change(customPicker, { target: { value: "#123456" } });
    expect(document.documentElement.style.getPropertyValue("--accent")).toBe("#123456");

    // Simulate page refresh / restart by unmounting and remounting
    firstRender.unmount();
    render(<Home />);
    expect(document.documentElement.style.getPropertyValue("--accent")).toBe(DEFAULT_ACCENT);
  });

  it("enables Q&A download immediately before answering any question and allows navigating between questions", async () => {
    const capturedBlobs: Blob[] = [];
    const createObjectURL = vi.fn((blob: Blob) => {
      capturedBlobs.push(blob);
      return "blob:mock-url";
    });
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(<Home />);
    const quiz = {
      title: "Immediate Export Sample",
      questions: [
        {
          id: "q1",
          question: "First question stem?",
          options: { A: "Alpha", B: "Beta", C: "Gamma", D: "Delta" },
          correct_answer: "A",
          topic_reference: "Topic 1",
          explanation: "Alpha is the first letter.",
          source_reference: null,
        },
        {
          id: "q2",
          question: "Second question stem?",
          options: { A: "One", B: "Two", C: "Three", D: "Four" },
          correct_answer: "B",
          topic_reference: "Topic 2",
          explanation: "Two is the second number.",
          source_reference: null,
        },
      ],
    };

    fireEvent.click(screen.getByRole("button", { name: /add study material/i }));
    fireEvent.click(screen.getByRole("tab", { name: /paste \/ import json/i }));
    fireEvent.change(screen.getByLabelText("Paste the AI’s JSON here"), { target: { value: JSON.stringify(quiz) } });
    fireEvent.click(screen.getByRole("button", { name: /start quiz/i }));

    // Download Q&A is immediately available without answering any question
    const downloadBtns = screen.getAllByRole("button", { name: /download q&a/i });
    expect(downloadBtns.length).toBeGreaterThan(0);

    fireEvent.click(downloadBtns[0]);
    // The download button opens a format menu; Markdown is the first option.
    const markdownItem = screen.getAllByRole("menuitem", { name: /markdown/i })[0];
    expect(markdownItem).toBeTruthy();
    fireEvent.click(markdownItem);
    await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(1));
    expect(clickSpy).toHaveBeenCalledTimes(1);
    const exportedText = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(capturedBlobs[0]);
    });
    expect(exportedText).toContain("**Question 1**");
    expect(exportedText).toContain("First question stem?");
    expect(exportedText).toContain("A. Alpha");
    expect(exportedText).toContain("Alpha is the first letter.");
    expect(exportedText).toContain("**Question 2**");
    expect(exportedText).toContain("Second question stem?");
    expect(exportedText).toContain("B. Two");
    expect(exportedText).toContain("Two is the second number.");

    // Navigate to Q2 via sidebar, then back to Q1 via Previous
    fireEvent.click(screen.getByRole("button", { name: "Question 2" }));
    expect(screen.getByRole("heading", { name: "Second question stem?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /previous/i }));
    expect(screen.getByRole("heading", { name: "First question stem?" })).toBeTruthy();
  });
});
