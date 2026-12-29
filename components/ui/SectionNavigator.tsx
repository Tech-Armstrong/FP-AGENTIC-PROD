"use client";

import { createPortal } from "react-dom";
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { CaretDown, CaretLeft, CaretRight, type Icon } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

/**
 * Shows a long report one section at a time, like slides: a section list on the side and
 * Previous / Next below. Sections are declared in place with <NavSection>, in reading order,
 * so adding a section to the report is just wrapping it -- the list and numbering follow.
 */

type SectionMeta = {
  id: string;
  label: string;
  icon?: Icon;
  group?: string;
  /** Position within its group; sections without one follow, in page order. */
  order?: number;
  ref: RefObject<HTMLDivElement | null>;
};

type Ctx = {
  active: string | null;
  dir: 1 | -1;
  register: (meta: SectionMeta) => () => void;
  goTo: (id: string) => void;
  /** Each section's end slot, where other sections can merge their content. */
  slots: Record<string, HTMLElement>;
  setSlot: (id: string, el: HTMLElement | null) => void;
};

const NavCtx = createContext<Ctx | null>(null);

function byDocumentOrder(a: SectionMeta, b: SectionMeta) {
  const ea = a.ref.current;
  const eb = b.ref.current;
  if (!ea || !eb) return 0;
  return ea.compareDocumentPosition(eb) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}

export function SectionNavigator({
  children,
  className,
  groupOrder,
}: {
  children: ReactNode;
  className?: string;
  /** Groups in this order, each gathering its sections wherever they sit on the page. */
  groupOrder?: readonly string[];
}) {
  const [registered, setSections] = useState<SectionMeta[]>([]);
  const sections = useMemo(() => {
    if (!groupOrder?.length) return registered;
    const rank = (g?: string) => {
      const i = groupOrder.indexOf(g ?? "");
      return i === -1 ? groupOrder.length : i;
    };
    // Array.sort is stable, so sections keep their page order within a group.
    return [...registered].sort(
      (a, b) => rank(a.group) - rank(b.group) || (a.order ?? Infinity) - (b.order ?? Infinity) || 0,
    );
  }, [registered, groupOrder]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [dir, setDir] = useState<1 | -1>(1);
  // Groups the advisor opened or closed by hand; otherwise only the current section's group is open.
  const [groupOpen, setGroupOpen] = useState<Record<string, boolean>>({});
  const rootRef = useRef<HTMLDivElement>(null);

  const [slots, setSlots] = useState<Record<string, HTMLElement>>({});
  const setSlot = useCallback((id: string, el: HTMLElement | null) => {
    setSlots((prev) => {
      if (el ? prev[id] === el : !(id in prev)) return prev;
      const next = { ...prev };
      if (el) next[id] = el;
      else delete next[id];
      return next;
    });
  }, []);

  const register = useCallback((meta: SectionMeta) => {
    setSections((prev) => [...prev.filter((s) => s.id !== meta.id), meta].sort(byDocumentOrder));
    return () => setSections((prev) => prev.filter((s) => s.id !== meta.id));
  }, []);

  const active = sections.some((s) => s.id === chosen) ? chosen : (sections[0]?.id ?? null);
  const index = sections.findIndex((s) => s.id === active);

  const go = (id: string) => {
    if (id === active) return;
    setDir(sections.findIndex((s) => s.id === id) > index ? 1 : -1);
    if (sections.find((s) => s.id === id)?.group !== sections[index]?.group) setGroupOpen({});
    setChosen(id);
    // Keep the start of the section in view when it changes from further down the page.
    const root = rootRef.current;
    if (root && root.getBoundingClientRect().top < 72) {
      window.scrollTo({ top: Math.max(0, root.getBoundingClientRect().top + window.scrollY - 88), behavior: "smooth" });
    }
  };

  const goRef = useRef(go);
  useLayoutEffect(() => {
    goRef.current = go;
  });
  const goTo = useCallback((id: string) => goRef.current(id), []);
  const ctx = useMemo(
    () => ({ active, dir, register, goTo, slots, setSlot }),
    [active, dir, register, goTo, slots, setSlot],
  );
  const groups = useMemo(() => {
    const out: { name: string; items: { meta: SectionMeta; n: number }[] }[] = [];
    sections.forEach((meta, i) => {
      const name = meta.group ?? "";
      const last = out[out.length - 1];
      if (last && last.name === name) last.items.push({ meta, n: i + 1 });
      else out.push({ name, items: [{ meta, n: i + 1 }] });
    });
    return out;
  }, [sections]);

  const prev = index > 0 ? sections[index - 1] : null;
  const next = index >= 0 && index < sections.length - 1 ? sections[index + 1] : null;

  const onRailKey = (e: KeyboardEvent) => {
    if ((e.key === "ArrowDown" || e.key === "ArrowRight") && next) {
      e.preventDefault();
      go(next.id);
    } else if ((e.key === "ArrowUp" || e.key === "ArrowLeft") && prev) {
      e.preventDefault();
      go(prev.id);
    }
  };

  return (
    <NavCtx.Provider value={ctx}>
      <div ref={rootRef} className={cn("grid gap-5 lg:grid-cols-[15.5rem_minmax(0,1fr)] lg:gap-7", className)}>
        <nav aria-label="Plan sections" className="min-w-0 lg:sticky lg:top-24 lg:self-start">
          <div
            role="tablist"
            aria-orientation="vertical"
            onKeyDown={onRailKey}
            className="flex gap-1.5 overflow-x-auto pb-1 lg:max-h-[calc(100vh-8rem)] lg:flex-col lg:gap-0 lg:overflow-y-auto lg:overflow-x-visible lg:pb-0 lg:pr-1"
          >
            {groups.map((g) => {
              const hasActive = g.items.some(({ meta }) => meta.id === active);
              const open = !g.name || (groupOpen[g.name] ?? hasActive);
              return (
              <div key={g.name || "_"} className="contents lg:mb-1.5 lg:block">
                {g.name ? (
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-expanded={open}
                    onClick={() => setGroupOpen((prev) => ({ ...prev, [g.name]: !open }))}
                    className={cn(
                      "hidden w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[10.5px] font-semibold uppercase tracking-[0.14em] transition-colors hover:text-heading lg:flex",
                      hasActive ? "text-heading" : "text-muted-foreground",
                    )}
                  >
                    <span className="flex-1">{g.name}</span>
                    {!open ? <span className="figure rounded bg-canvas px-1.5 text-[10px] tracking-normal text-muted-foreground">{g.items.length}</span> : null}
                    <CaretDown size={11} weight="bold" className={cn("transition-transform duration-200", !open && "-rotate-90")} />
                  </button>
                ) : null}
                {g.items.map(({ meta, n }) => {
                  const on = meta.id === active;
                  const SectionIcon = meta.icon;
                  return (
                    <button
                      key={meta.id}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      tabIndex={on ? 0 : -1}
                      onClick={() => go(meta.id)}
                      className={cn(
                        "group relative flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg px-2.5 py-2 text-left text-[13px] font-medium transition-colors lg:w-full lg:whitespace-normal",
                        !open && "lg:hidden",
                        on
                          ? "bg-blue-50 text-blue-800 dark:bg-blue-950/50 dark:text-blue-200"
                          : "text-body hover:bg-canvas hover:text-heading",
                      )}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          "absolute inset-y-1.5 left-0 hidden w-[3px] rounded-full bg-blue-600 transition-opacity lg:block dark:bg-blue-400",
                          on ? "opacity-100" : "opacity-0",
                        )}
                      />
                      <span className={cn("figure w-5 text-[11px] font-semibold", on ? "text-blue-700 dark:text-blue-300" : "text-muted-foreground")}>
                        {String(n).padStart(2, "0")}
                      </span>
                      {SectionIcon ? (
                        <SectionIcon size={16} weight="duotone" className={cn("shrink-0", on ? "" : "text-muted-foreground group-hover:text-body")} />
                      ) : null}
                      <span className="min-w-0 leading-snug">{meta.label}</span>
                    </button>
                  );
                })}
              </div>
              );
            })}
          </div>
        </nav>

        <div className="min-w-0">
          {children}
          {sections.length > 1 && (
            <div className="mt-6 flex items-center gap-3 border-t border-border pt-4">
              <button
                type="button"
                onClick={() => prev && go(prev.id)}
                disabled={!prev}
                className="group inline-flex min-w-0 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm font-medium text-body transition-colors hover:bg-canvas hover:text-heading disabled:invisible"
              >
                <CaretLeft size={16} weight="bold" className="shrink-0 transition-transform group-hover:-translate-x-0.5" />
                <span className="min-w-0">
                  <span className="block text-[11px] text-muted-foreground">Previous</span>
                  <span className="block truncate">{prev?.label}</span>
                </span>
              </button>
              <span className="figure mx-auto text-xs font-medium text-muted-foreground">
                {index + 1} / {sections.length}
              </span>
              <button
                type="button"
                onClick={() => next && go(next.id)}
                disabled={!next}
                className="group inline-flex min-w-0 items-center gap-2 rounded-lg px-2.5 py-2 text-right text-sm font-medium text-body transition-colors hover:bg-canvas hover:text-heading disabled:invisible"
              >
                <span className="min-w-0">
                  <span className="block text-[11px] text-muted-foreground">Next</span>
                  <span className="block truncate">{next?.label}</span>
                </span>
                <CaretRight size={16} weight="bold" className="shrink-0 transition-transform group-hover:translate-x-0.5" />
              </button>
            </div>
          )}
        </div>
      </div>
    </NavCtx.Provider>
  );
}

/** Opens another section by id, from inside the navigator (a no-op outside it). */
export function useGoToSection() {
  return useContext(NavCtx)?.goTo ?? (() => {});
}

/**
 * One section of a SectionNavigator. Outside a navigator it simply renders its children,
 * so a section can be reused on its own. Inactive sections stay mounted but hidden.
 *
 * `mergeInto` / `replacedBy` name another section: while that one exists, this section
 * draws at the end of it, or not at all, instead of being listed on its own.
 */
export function NavSection({
  id,
  label,
  icon,
  group,
  order,
  mergeInto,
  replacedBy,
  children,
}: {
  id: string;
  label: string;
  icon?: Icon;
  group?: string;
  order?: number;
  mergeInto?: string;
  replacedBy?: string;
  children: ReactNode;
}) {
  const ctx = useContext(NavCtx);
  const ref = useRef<HTMLDivElement>(null);
  const register = ctx?.register;
  const setSlot = ctx?.setSlot;
  const host = mergeInto ? ctx?.slots[mergeInto] : undefined;
  const replaced = Boolean(replacedBy && ctx?.slots[replacedBy]);
  const standalone = !host && !replaced;

  useLayoutEffect(() => {
    if (!register || !standalone) return;
    return register({ id, label, icon, group, order, ref });
  }, [register, standalone, id, label, icon, group, order]);

  const slotRef = useCallback((el: HTMLDivElement | null) => setSlot?.(id, el), [setSlot, id]);

  if (!ctx) return <>{children}</>;
  if (replaced) return null;
  if (host) return createPortal(<div className="mt-7 [&>.mb-7]:mb-0">{children}</div>, host);
  const on = ctx.active === id;
  return (
    <div
      ref={ref}
      role="tabpanel"
      aria-label={label}
      hidden={!on}
      data-section={id}
      className={cn(on && "tab-panel-enter", "[&>.mb-7]:mb-0")}
      style={{ "--tab-shift": `${ctx.dir * 14}px` } as CSSProperties}
    >
      {children}
      <div ref={slotRef} />
    </div>
  );
}
