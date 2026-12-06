import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Analytics } from "@vercel/analytics/next";
import { AppearanceProvider } from "@/components/Topbar";
import { THEME_COOKIE_NAME, type ThemeMode } from "@/lib/theme";
import "./globals.css";

export const metadata: Metadata = {
  title: "Recall Lab — Study with intention",
  description: "Turn AI-made questions into a focused, interactive study session.",
};

export default async function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  const cookieStore = await cookies();
  const saved = cookieStore.get(THEME_COOKIE_NAME)?.value;
  const initialTheme: ThemeMode = saved === "dark" || saved === "light" ? saved : "light";

  return (
    <html lang="en" data-theme={initialTheme}>
      <body>
        <AppearanceProvider initialTheme={initialTheme}>
          {children}
        </AppearanceProvider>
        <Analytics />
      </body>
    </html>
  );
}
