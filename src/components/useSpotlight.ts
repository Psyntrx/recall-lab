"use client";

import { useEffect } from "react";

/**
 * Pointer spotlight for the hover system.
 *
 * One passive, document-level listener writes the pointer position into CSS
 * variables on the nearest `.spotlight` ancestor, so every card can show a soft
 * accent glow without per-component React state or per-card listeners. The
 * write is throttled to a frame and only touches composited custom properties.
 *
 * Disabled for touch-only pointers and for `prefers-reduced-motion`.
 */
export function useSpotlightSurface() {
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let frame = 0;
    let active: HTMLElement | null = null;
    let pointerX = 0;
    let pointerY = 0;

    const paint = () => {
      frame = 0;
      if (!active) return;
      const rect = active.getBoundingClientRect();
      active.style.setProperty("--spot-x", `${pointerX - rect.left}px`);
      active.style.setProperty("--spot-y", `${pointerY - rect.top}px`);
    };

    const place = (element: HTMLElement, x: number, y: number) => {
      const rect = element.getBoundingClientRect();
      element.style.setProperty("--spot-x", `${x - rect.left}px`);
      element.style.setProperty("--spot-y", `${y - rect.top}px`);
    };

    const onPointerMove = (event: PointerEvent) => {
      const target =
        event.target instanceof Element ? event.target.closest<HTMLElement>(".spotlight") : null;

      if (target !== active) {
        active = target;
        if (active) place(active, event.clientX, event.clientY);
      }
      if (!active) return;

      pointerX = event.clientX;
      pointerY = event.clientY;
      if (!frame) frame = window.requestAnimationFrame(paint);
    };

    document.addEventListener("pointermove", onPointerMove, { passive: true });
    return () => {
      document.removeEventListener("pointermove", onPointerMove);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);
}
