"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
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

export function applyAccentVariables(accent: string) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const rgb = hexToRgb(accent);
  root.style.setProperty("--accent", accent);
  root.style.setProperty("--accent-contrast", getContrastColor(accent));
  if (rgb) {
    root.style.setProperty("--accent-soft", `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.12)`);
    root.style.setProperty("--accent-border", `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.45)`);
    root.style.setProperty("--accent-ring", `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.24)`);
  }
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

  useEffect(() => {
    applyAccentVariables(accent);
  }, [accent]);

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
  }, [ctx, fallbackAccent]);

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
        <div className="accent-control-wrap">
          <button
            type="button"
            className="icon-control-btn"
            onClick={() => setPaletteOpen((o) => !o)}
            aria-expanded={paletteOpen}
            aria-label="Customize accent colour"
            title="Temporary accent colour (resets on refresh)"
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
          title={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
        >
          {theme === "light" ? <MoonIcon size={15} /> : <SunIcon size={15} />}
        </button>
      </div>
    </header>
  );
}
