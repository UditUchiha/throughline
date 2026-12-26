'use client';

import { useMemo, useState } from 'react';
import type { Evidence } from '@/lib/agent-events';
import { isCorpusTool, searchedPlace, sourceName } from '@/lib/narrate';
import { displayTitle, splitPassage, supportingUnit, type PassageUnit } from '@/lib/passage';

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

/** Number, title and source of a cited passage. */
export function SourceHeading({ label, evidence }: { label: number; evidence: Evidence }) {
  return (
    <span className="flex items-baseline gap-3">
      <span className="font-serif text-lg font-semibold text-annotation">{label}</span>
      <span className="min-w-0">
        <span className="block leading-snug font-semibold text-ink">
          {displayTitle(evidence.title)}
        </span>
        <SourceTag evidence={evidence} />
      </span>
    </span>
  );
}

/** A cited passage, shown around the sentence the claim most likely rests on. */
export function Passage({
  evidence,
  claim,
  preview = false,
}: {
  evidence: Evidence;
  claim: string;
  /** Holds still and cannot be opened further. */
  preview?: boolean;
}) {
  const [whole, setWhole] = useState(false);
  const units = useMemo(() => splitPassage(evidence), [evidence]);
  const support = useMemo(() => supportingUnit(units, claim), [units, claim]);

  // One unit either side of the supporting one; without a match, the opening.
  const from = whole || support === null ? 0 : Math.max(support - 1, 0);
  const to = whole ? units.length : Math.min((support ?? 0) + 2, units.length);

  return (
    <>
      <div className="font-serif text-[1.0625rem] leading-relaxed text-ink">
        {from > 0 && <span className="text-graphite">… </span>}
        <Units
          units={units.slice(from, to)}
          marked={support === null ? null : support - from}
          sweep={!preview}
        />
        {to < units.length && <span className="text-graphite"> …</span>}
      </div>
      {support === null && (
        <p className="mt-2 text-sm text-graphite">
          No single sentence stands out here, so read the passage itself.
        </p>
      )}
      {!preview && (whole || from > 0 || to < units.length) && (
        <button
          type="button"
          onClick={() => setWhole((value) => !value)}
          className="mt-2 text-sm font-semibold text-annotation underline-offset-4 hover:underline"
        >
          {whole ? 'Show less' : 'Show the whole passage'}
        </button>
      )}
    </>
  );
}

function Units({
  units,
  marked,
  sweep,
}: {
  units: PassageUnit[];
  marked: number | null;
  sweep: boolean;
}) {
  const chat = units.some((unit) => unit.speaker);
  return units.map((unit, index) => {
    const text =
      index === marked ? (
        <mark className={`highlight ${sweep ? 'highlight-sweep' : ''}`}>{unit.text}</mark>
      ) : (
        unit.text
      );
    if (!chat) return <span key={index}>{text} </span>;
    return (
      <span key={index} className="mt-1.5 block first:mt-0">
        {unit.speaker && (
          <span className="font-sans text-sm font-semibold text-graphite">{unit.speaker} </span>
        )}
        {text}
      </span>
    );
  });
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
