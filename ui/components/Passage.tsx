'use client';

import { useMemo, useState } from 'react';
import type { Evidence } from '@/lib/agent-events';
import { lineFor } from '@/lib/lines';
import { displayTitle, splitPassage, supportingUnit, type PassageUnit } from '@/lib/passage';
import { Badge, placeOf } from './Lines';

/**
 * A passage, shown around the sentence that best matches `claim`: a claim in an answer, or the
 * words someone searched for.
 */
export function Passage({
  evidence,
  claim,
  searched = false,
}: {
  evidence: Evidence;
  claim: string;
  searched?: boolean;
}) {
  const [whole, setWhole] = useState(false);
  const units = useMemo(() => splitPassage(evidence), [evidence]);
  const support = useMemo(() => supportingUnit(units, claim), [units, claim]);

  // One unit either side of the supporting one; without a match, the opening.
  const from = whole || support === null ? 0 : Math.max(support - 1, 0);
  const to = whole ? units.length : Math.min((support ?? 0) + 2, units.length);

  return (
    <>
      <div className="leading-[27px] lg:text-lg lg:leading-[29px]">
        {from > 0 && '… '}
        <Units units={units.slice(from, to)} marked={support === null ? null : support - from} />
        {to < units.length && ' …'}
      </div>
      {support === null && !searched && (
        <p className="mt-2 text-base leading-[23px] text-soft">
          No single sentence stands out here, so read the document itself.
        </p>
      )}
      {(whole || from > 0 || to < units.length) && (
        <button
          type="button"
          onClick={() => setWhole((value) => !value)}
          className="link min-h-11 font-bold"
        >
          {whole ? 'Show less' : 'Show the whole document'}
        </button>
      )}
    </>
  );
}

function Units({ units, marked }: { units: PassageUnit[]; marked: number | null }) {
  const chat = units.some((unit) => unit.speaker);
  return units.map((unit, index) => {
    const text = index === marked ? <mark className="mark sweep">{unit.text}</mark> : unit.text;
    if (!chat) return <span key={index}>{text} </span>;
    return (
      <span key={index} className="mt-2 block first:mt-0">
        {unit.speaker && (
          <span className="block text-base leading-[22px] font-bold">{unit.speaker}</span>
        )}
        {text}
      </span>
    );
  });
}

/** A document that was found but not cited: its title and opening, or all of it once opened. */
export function FoundDocument({ evidence }: { evidence: Evidence }) {
  const [open, setOpen] = useState(false);
  const units = useMemo(() => splitPassage(evidence), [evidence]);
  return (
    <li className="border-t border-rule py-3.5">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex min-h-11 w-full items-center gap-3 text-left text-lg leading-[23px] font-bold"
      >
        <Badge line={lineFor(evidence.source)} label={placeOf(evidence)} />
        <span className="link">{displayTitle(evidence.title)}</span>
      </button>
      <p className={`mt-1 max-w-[62ch] ${open ? '' : 'line-clamp-2 text-soft'}`}>
        {units
          .map((unit) => (unit.speaker ? `${unit.speaker}: ${unit.text}` : unit.text))
          .join(' ')}
      </p>
    </li>
  );
}
