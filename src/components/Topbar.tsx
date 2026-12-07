"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { MoonIcon, PaletteIcon, PlusIcon, SunIcon, TerminalIcon } from "./Icons";
import { THEME_COOKIE_NAME, type ThemeMode } from "@/lib/theme";

export type { ThemeMode };
export { THEME_COOKIE_NAME };

export type AccentPreset = {
  id: string;
  label: string;
  value: string;
};

export const DEFAULT_ACCENT = "#d96b27";

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: "electric-blue", label: "Electric Blue", value: "#3b82f6" },
  { id: "soft-violet", label: "Soft Violet", value: "#8b5cf6" },
  { id: "rose-pink", label: "Rose Pink", value: "#e11d74" },
  { id: "emerald-green", label: "Emerald Green", value: "#10b981" },
  { id: "champagne-gold", label: "Champagne Gold", value: "#c89b3c" },
  { id: "burnt-orange", label: "Burnt Orange", value: "#d96b27" },
];

function writeThemeCookie(next: ThemeMode) {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-theme", next);
  document.cookie = `${THEME_COOKIE_NAME}=${next}; path=/; max-age=31536000; SameSite=Lax`;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.replace("#", "").trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function getContrastColor(hex: string): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return "#ffffff";
  const luminance = (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
  return luminance > 0.6 ? "#111827" : "#ffffff";
}

function rgbToHsl({ r, g, b }: { r: number; g: number; b: number }) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const delta = max - min;
  if (delta === 0) return { h: 0, s: 0, l };
  const s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let h: number;
  if (max === rn) h = ((gn - bn) / delta) % 6;
  else if (max === gn) h = (bn - rn) / delta + 2;
  else h = (rn - gn) / delta + 4;
  h *= 60;
  return { h: h < 0 ? h + 360 : h, s, l };
}

function hslToRgb(h: number, s: number, l: number) {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  let triplet: [number, number, number];
  if (hue < 60) triplet = [c, x, 0];
  else if (hue < 120) triplet = [x, c, 0];
  else if (hue < 180) triplet = [0, c, x];
  else if (hue < 240) triplet = [0, x, c];
  else if (hue < 300) triplet = [x, 0, c];
  else triplet = [c, 0, x];
  return {
    r: Math.round((triplet[0] + m) * 255),
    g: Math.round((triplet[1] + m) * 255),
    b: Math.round((triplet[2] + m) * 255),
  };
}

/**
 * Writes the accent into the shared CSS variables so the ambient gradient,
 * glass tint, buttons, rings and controls all move together.
 */
export function applyAccentVariables(accent: string) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const rgb = hexToRgb(accent);
  const dark = root.getAttribute("data-theme") === "dark";
  root.style.setProperty("--accent", accent);
  root.style.setProperty("--accent-contrast", getContrastColor(accent));
  if (!rgb) return;

  // A neighbouring hue keeps the ambient wash from reading as one flat colour.
  const { h, s, l } = rgbToHsl(rgb);
  const secondary = hslToRgb(h - 14, Math.min(1, s * 1.05), Math.max(0.16, l * 0.9));

  root.style.setProperty("--accent-rgb", `${rgb.r}, ${rgb.g}, ${rgb.b}`);
  root.style.setProperty("--accent-rgb-2", `${secondary.r}, ${secondary.g}, ${secondary.b}`);
  root.style.setProperty("--accent-soft", `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${dark ? 0.2 : 0.12})`);
  root.style.setProperty("--accent-border", `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${dark ? 0.56 : 0.45})`);
  root.style.setProperty("--accent-ring", `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${dark ? 0.34 : 0.24})`);

  // Write the ambient light as concrete colours too. The background layer must
  // follow the accent on every repaint, not only where `rgba(var(...))` is
  // re-resolved, so the values are derived here once per accent/theme change.
  const ambient = dark
    ? { a: 0.44, b: 0.34, c: 0.22, lineA: 0.24, lineB: 0.18, hover: 0.09 }
    : { a: 0.28, b: 0.22, c: 0.14, lineA: 0.13, lineB: 0.1, hover: 0.06 };
  root.style.setProperty("--ambient-a", `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${ambient.a})`);
  root.style.setProperty(
    "--ambient-b",
    `rgba(${secondary.r}, ${secondary.g}, ${secondary.b}, ${ambient.b})`
  );
  root.style.setProperty("--ambient-c", `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${ambient.c})`);
  root.style.setProperty("--ambient-line-a", `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${ambient.lineA})`);
  root.style.setProperty(
    "--ambient-line-b",
    `rgba(${secondary.r}, ${secondary.g}, ${secondary.b}, ${ambient.lineB})`
  );
  root.style.setProperty("--hover-wash", `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${ambient.hover})`);
}

type AppearanceContextValue = {
  theme: ThemeMode;
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;
  accent: string;
  setAccent: (color: string) => void;
};

const AppearanceContext = createContext<AppearanceContextValue | null>(null);

export function AppearanceProvider({
  initialTheme = "light",
  children,
}: {
  initialTheme?: ThemeMode;
  children: ReactNode;
}) {
  const [theme, setThemeState] = useState<ThemeMode>(initialTheme);
  // Temporary accent colour: intentionally NOT persisted so refresh/restart resets to DEFAULT_ACCENT
  const [accent, setAccent] = useState<string>(DEFAULT_ACCENT);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  // Re-derive the theme-dependent alphas whenever either axis changes.
  useEffect(() => {
    applyAccentVariables(accent);
  }, [accent, theme]);

  const setTheme = (next: ThemeMode) => {
    setThemeState(next);
    writeThemeCookie(next);
  };

  const toggleTheme = () => {
    const next: ThemeMode = theme === "light" ? "dark" : "light";
    setTheme(next);
  };

  return (
    <AppearanceContext.Provider value={{ theme, setTheme, toggleTheme, accent, setAccent }}>
      {children}
    </AppearanceContext.Provider>
  );
}

export function useAppearanceState(): AppearanceContextValue {
  const ctx = useContext(AppearanceContext);
  const [fallbackTheme, setFallbackTheme] = useState<ThemeMode>("light");
  const [fallbackAccent, setFallbackAccent] = useState<string>(DEFAULT_ACCENT);

  useEffect(() => {
    if (ctx) return;
    document.documentElement.setAttribute("data-theme", fallbackTheme);
  }, [ctx, fallbackTheme]);

  useEffect(() => {
    if (ctx) return;
    applyAccentVariables(fallbackAccent);
  }, [ctx, fallbackAccent, fallbackTheme]);

  if (ctx) return ctx;

  return {
    theme: fallbackTheme,
    setTheme: (next: ThemeMode) => {
      setFallbackTheme(next);
      writeThemeCookie(next);
    },
    toggleTheme: () => {
      const next: ThemeMode = fallbackTheme === "light" ? "dark" : "light";
      setFallbackTheme(next);
      writeThemeCookie(next);
    },
    accent: fallbackAccent,
    setAccent: setFallbackAccent,
  };
}

type TopbarProps = {
  theme: ThemeMode;
  onToggleTheme: () => void;
  accent: string;
  onChangeAccent: (color: string) => void;
  statusLabel?: string;
  isLink?: boolean;
};

export function Topbar({
  theme,
  onToggleTheme,
  accent,
  onChangeAccent,
  isLink = true,
}: TopbarProps) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const paletteRef = useRef<HTMLDivElement | null>(null);

  // Popover dismissal: Escape or a pointer outside the control closes it.
  useEffect(() => {
    if (!paletteOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!paletteRef.current?.contains(event.target as Node)) setPaletteOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPaletteOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [paletteOpen]);

  const brandContent = (
    <>
      <span className="brand-mark" aria-hidden="true">
        <TerminalIcon size={14} />
      </span>
      <span className="brand-text">RECALL LAB</span>
    </>
  );

  return (
    <header className="topbar">
      <div className="topbar-left">
        {isLink ? (
          <Link className="brand" href="/">
            {brandContent}
          </Link>
        ) : (
          <span className="brand">{brandContent}</span>
        )}
      </div>

      <div className="topbar-controls">
        <div className="accent-control-wrap" ref={paletteRef}>
          <button
            type="button"
            className="icon-control-btn"
            onClick={() => setPaletteOpen((o) => !o)}
            aria-expanded={paletteOpen}
            aria-label="Customize accent colour"
            data-tip="Accent"
          >
            <PaletteIcon size={15} />
            <span className="accent-swatch-dot" style={{ backgroundColor: accent }} />
          </button>

          {paletteOpen && (
            <div className="accent-popover" role="region" aria-label="Accent colour picker">
              <div className="accent-popover-header">
                <span>Session Accent</span>
                <small>Resets on refresh</small>
              </div>
              <div className="accent-swatches">
                {ACCENT_PRESETS.map((preset) => {
                  const active = accent.toLowerCase() === preset.value.toLowerCase();
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className={`swatch-btn ${active ? "active" : ""}`}
                      style={{ backgroundColor: preset.value }}
                      onClick={() => onChangeAccent(preset.value)}
                      aria-label={`Select ${preset.label} accent`}
                      aria-pressed={active}
                      title={preset.label}
                    />
                  );
                })}
                <label className="custom-color-picker" title="Choose custom colour">
                  <input
                    type="color"
                    aria-label="Custom accent colour"
                    value={accent}
                    onChange={(e) => onChangeAccent(e.target.value)}
                  />
                  <span className="custom-color-ring" aria-hidden="true">
                    <PlusIcon size={11} />
                  </span>
                </label>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          className="icon-control-btn"
          onClick={onToggleTheme}
          aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
          data-tip={`Themes · ${theme === "light" ? "Light mode" : "Dark mode"}`}
        >
          {theme === "light" ? <MoonIcon size={15} /> : <SunIcon size={15} />}
        </button>
      </div>
    </header>
  );
}
