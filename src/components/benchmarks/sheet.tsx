"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

// A bottom sheet: a modal dialog that keeps keyboard focus inside, closes on
// Escape or a tap outside, locks the page behind it and hands focus back to
// whatever opened it.
const focusable = "button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])";

export function Sheet({ labelId, title, subtitle, onClose, children }: { labelId: string; title: string; subtitle?: ReactNode; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    const page = document.documentElement;
    const overflow = page.style.overflow;
    page.style.overflow = "hidden";
    return () => { page.style.overflow = overflow; opener?.focus?.(); };
  }, []);

  // On the document, not the dialog: when the focused button goes away (Share my PB turns into "Shared"),
  // focus falls to the page and Escape and Tab must still belong to the sheet.
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    function keys(event: KeyboardEvent) {
      const box = dialog.current;
      if (!box) return;
      if (event.key === "Escape") { event.stopPropagation(); close.current(); return; }
      if (event.key !== "Tab") return;
      const items = [...box.querySelectorAll<HTMLElement>(focusable)];
      if (items.length === 0) { event.preventDefault(); return; }
      const first = items[0]!;
      const end = items[items.length - 1]!;
      const active = document.activeElement;
      const inside = active instanceof Node && box.contains(active);
      if (!inside) { event.preventDefault(); (event.shiftKey ? end : first).focus(); }
      else if (event.shiftKey && (active === first || active === box)) { event.preventDefault(); end.focus(); }
      else if (!event.shiftKey && active === end) { event.preventDefault(); first.focus(); }
    }
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, []);

  return createPortal(
    <div className="bm-scrim" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={dialog} className="bm-sheet" role="dialog" aria-modal="true" aria-labelledby={labelId} tabIndex={-1}>
        <header className="bm-sheet-top">
          <div>
            <h2 id={labelId}>{title}</h2>
            {subtitle && <p className="bm-sheet-sub">{subtitle}</p>}
          </div>
          <button type="button" className="bm-icon-button" onClick={onClose} aria-label="Close"><X size={22} aria-hidden="true" /></button>
        </header>
        <div className="bm-sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
