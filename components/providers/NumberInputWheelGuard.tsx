"use client";

import { useEffect } from "react";

/**
 * Browsers step a focused <input type="number"> when the mouse wheel moves over it, which silently
 * changes amounts while the user is just scrolling the page. Blurring the field on wheel stops the
 * step and lets the page scroll as normal.
 */
export function NumberInputWheelGuard() {
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      const el = e.target;
      if (el instanceof HTMLInputElement && el.type === "number" && el === document.activeElement) {
        el.blur();
      }
    };
    document.addEventListener("wheel", onWheel, { capture: true, passive: true });
    return () => document.removeEventListener("wheel", onWheel, { capture: true });
  }, []);
  return null;
}
