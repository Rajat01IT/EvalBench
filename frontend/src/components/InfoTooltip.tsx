import { useEffect, useRef, useState } from "react";
import { Info } from "lucide-react";
import { GLOSSARY_MAP } from "../data/glossary";

export function InfoTooltip({ term, customText }: { term: string; customText?: string }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement | null>(null);
  const entry = GLOSSARY_MAP[term];

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!entry && !customText) return null;

  const title = entry?.term || term;
  const body = customText || entry.short;
  const example = entry?.example;

  return (
    <span
      className="tooltip-wrap"
      ref={wrapRef}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        className="tooltip-trigger"
        aria-label={`Explain ${title}`}
        aria-expanded={open}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        <Info size={13} />
      </button>
      {open && (
        <span className="tooltip-popover" role="tooltip">
          <strong>{title}</strong>
          <span>{body}</span>
          {example && <em className="tooltip-example">Example: {example}</em>}
        </span>
      )}
    </span>
  );
}
