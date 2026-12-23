"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

type Rect = { x: number; y: number; w: number; h: number };

/**
 * Segmented tab bar with one highlight "card" that glides between tabs instead of jumping.
 * The highlight is measured from the active button, so it follows wrapping and resizes.
 */
export function SlidingTabs<T extends string>({
  tabs,
  active,
  onChange,
  renderTab,
  className,
  tabClassName,
  indicatorClassName = "rounded-xl",
}: {
  tabs: readonly T[];
  active: T;
  onChange: (tab: T) => void;
  renderTab: (tab: T, isActive: boolean) => ReactNode;
  className?: string;
  tabClassName?: string;
  /** Shape of the gliding highlight, to match the buttons' radius. */
  indicatorClassName?: string;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef(new Map<T, HTMLButtonElement>());
  const [rect, setRect] = useState<Rect | null>(null);
  const [animate, setAnimate] = useState(false);
  const tabKey = tabs.join("\u0000");

  useLayoutEffect(() => {
    const measure = () => {
      const btn = btnRefs.current.get(active);
      if (!btn) return;
      const next = { x: btn.offsetLeft, y: btn.offsetTop, w: btn.offsetWidth, h: btn.offsetHeight };
      setRect((prev) =>
        prev && prev.x === next.x && prev.y === next.y && prev.w === next.w && prev.h === next.h ? prev : next,
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const ro = new ResizeObserver(measure);
    if (listRef.current) ro.observe(listRef.current);
    return () => ro.disconnect();
  }, [active, tabKey]);

  // Enable the glide only after the first placement, so the highlight doesn't fly in from the corner.
  useLayoutEffect(() => {
    if (rect && !animate) {
      const id = requestAnimationFrame(() => setAnimate(true));
      return () => cancelAnimationFrame(id);
    }
  }, [rect, animate]);

  return (
    <div ref={listRef} role="tablist" className={cn("relative", className)}>
      {rect && (
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute left-0 top-0 bg-surface shadow-elevation-sm ring-1 ring-border",
            indicatorClassName,
            animate && "transition-[transform,width,height] duration-[420ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
          )}
          style={{ transform: `translate(${rect.x}px, ${rect.y}px)`, width: rect.w, height: rect.h }}
        />
      )}
      {tabs.map((tab) => {
        const isActive = tab === active;
        return (
          <button
            key={tab}
            ref={(el) => {
              if (el) btnRefs.current.set(tab, el);
              else btnRefs.current.delete(tab);
            }}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab)}
            className={cn(
              "relative z-[1] transition-colors duration-300",
              isActive ? "text-heading" : "text-muted-foreground hover:text-heading",
              tabClassName,
            )}
          >
            {renderTab(tab, isActive)}
          </button>
        );
      })}
    </div>
  );
}
