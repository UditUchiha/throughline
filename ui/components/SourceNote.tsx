'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Evidence } from '@/lib/agent-events';
import { isCorpusTool, searchedPlace, sourceName } from '@/lib/narrate';
import { displayTitle, splitPassage, supportingUnits, type PassageUnit } from '@/lib/passage';

const SOURCE_COLOR: Record<string, string> = {
  mail: 'text-mail',
  chat: 'text-chat',
  notes: 'text-notes',
};

export function SourceTag({ evidence: { source, tool } }: { evidence: Evidence }) {
  return (
    <span className={`text-sm font-semibold ${SOURCE_COLOR[source ?? ''] ?? 'text-graphite'}`}>
      {isCorpusTool(tool) ? sourceName(source) : searchedPlace(tool)}
    </span>
  );
}

/**
 * A cited passage, shown around the sentence the claim most likely rests on.
 * `flash` changes every time a reader follows a citation here, which replays the sweep.
 */
export function SourceNote({
  marker,
  label = marker,
  evidence,
  claims,
  flash,
  expandable = true,
}: {
  marker: number;
  label?: number;
  evidence: Evidence;
  claims: string[];
  flash: number | null;
  expandable?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  const [whole, setWhole] = useState(false);
  const units = useMemo(() => splitPassage(evidence), [evidence]);
  const support = useMemo(() => supportingUnits(units, claims), [units, claims]);

  useEffect(() => {
    if (flash === null) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    ref.current?.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'nearest' });
  }, [flash]);

  // The excerpt runs from one unit before the first supporting unit to one after the
  // last; without a match, it is the opening.
  const first = support.at(0);
  const last = support.at(-1);
  const from = whole || first === undefined ? 0 : Math.max(first - 1, 0);
  const to = whole
    ? units.length
    : last === undefined
      ? Math.min(2, units.length)
      : Math.min(last + 2, units.length);
  const shown = units.slice(from, to);
  const marked = new Set(support.map((index) => index - from));
  const trimmed = from > 0 || to < units.length;

  return (
    <article
      ref={ref}
      id={expandable ? `source-${marker}` : undefined}
      tabIndex={-1}
      className="scroll-mt-24 focus:outline-none"
      aria-label={`Source ${label}: ${displayTitle(evidence.title)}`}
    >
      <header className="flex items-baseline gap-3">
        <span className="font-serif text-lg font-semibold text-annotation">{label}</span>
        <div className="min-w-0">
          <h3 className="font-semibold leading-snug text-ink">{displayTitle(evidence.title)}</h3>
          <SourceTag evidence={evidence} />
        </div>
      </header>

      <div className="mt-2 ml-7 font-serif text-[1.0625rem] leading-relaxed text-ink">
        {from > 0 && <span className="text-graphite">… </span>}
        <Units units={shown} marked={marked} flash={flash} />
        {to < units.length && <span className="text-graphite"> …</span>}
      </div>

      {expandable && (trimmed || whole) ? (
        <button
          type="button"
          onClick={() => setWhole((value) => !value)}
          className="mt-2 ml-7 text-sm font-semibold text-annotation underline-offset-4 hover:underline"
        >
          {whole ? 'Show less' : 'Show the whole passage'}
        </button>
      ) : null}
    </article>
  );
}

function Units({
  units,
  marked,
  flash,
}: {
  units: PassageUnit[];
  marked: Set<number>;
  flash: number | null;
}) {
  const chat = units.some((unit) => unit.speaker);
  if (chat) {
    return (
      <span className="block space-y-1.5">
        {units.map((unit, index) => (
          <span key={index} className="block">
            {unit.speaker && (
              <span className="font-sans text-sm font-semibold text-graphite">{unit.speaker} </span>
            )}
            <Marked text={unit.text} on={marked.has(index)} flash={flash} />
          </span>
        ))}
      </span>
    );
  }
  return (
    <>
      {units.map((unit, index) => (
        <span key={index}>
          {index > 0 && ' '}
          <Marked text={unit.text} on={marked.has(index)} flash={flash} />
        </span>
      ))}
    </>
  );
}

function Marked({ text, on, flash }: { text: string; on: boolean; flash: number | null }) {
  if (!on) return <>{text}</>;
  // Keyed on the flash so a repeat visit restarts the sweep instead of doing nothing.
  return (
    <mark key={flash ?? 'still'} className={`highlight ${flash !== null ? 'highlight-sweep' : ''}`}>
      {text}
    </mark>
  );
}

/** A passage that was read but not cited: title, source and its opening. */
export function UncitedSource({ evidence }: { evidence: Evidence }) {
  const [open, setOpen] = useState(false);
  const units = useMemo(() => splitPassage(evidence), [evidence]);
  return (
    <li className="py-3">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="w-full text-left"
      >
        <span className="font-semibold text-ink">{displayTitle(evidence.title)}</span>{' '}
        <SourceTag evidence={evidence} />
      </button>
      <p className={`mt-1 font-serif leading-relaxed text-graphite ${open ? '' : 'line-clamp-2'}`}>
        {units
          .map((unit) => (unit.speaker ? `${unit.speaker}: ${unit.text}` : unit.text))
          .join(' ')}
      </p>
    </li>
  );
}
