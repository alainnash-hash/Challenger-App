"use client";

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

const focusable = "button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])";

// A small sheet from the bottom of the screen for a card's details (Nash, 7 Dec:
// tapping a mission "doesnt click"). It keeps focus inside, Escape or a tap on
// the dimmed page closes it, and closing puts focus back on the card.
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const page = document.documentElement;
    const overflow = page.style.overflow;
    page.style.overflow = "hidden";
    panel.current?.focus();
    return () => { page.style.overflow = overflow; opener?.focus?.(); };
  }, []);

  function keys(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") { event.stopPropagation(); onClose(); return; }
    if (event.key !== "Tab" || !panel.current) return;
    const items = [...panel.current.querySelectorAll<HTMLElement>(focusable)];
    if (items.length === 0) { event.preventDefault(); return; }
    const first = items[0]!, end = items.at(-1)!, active = document.activeElement;
    if (event.shiftKey && (active === first || active === panel.current)) { event.preventDefault(); end.focus(); }
    else if (!event.shiftKey && active === end) { event.preventDefault(); first.focus(); }
  }

  return createPortal(
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <div ref={panel} className="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} onKeyDown={keys} onClick={(event) => event.stopPropagation()}>
        <div className="sheet-top">
          <h2 className="sheet-title">{title}</h2>
          <button type="button" className="sheet-close" onClick={onClose} aria-label="Close"><X size={20} aria-hidden="true" /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
