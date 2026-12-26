import type { AnswerPart } from '@/lib/passage';
import type { Line } from '@/lib/lines';

/** A cited source, by the marker the answer uses for it. */
export interface Cited {
  label: number;
  line: Line;
  title: string;
}

/** The citation being looked at: a source, and the claim it was opened from. */
export interface Choice {
  marker: number;
  part: AnswerPart | null;
}

/** The answer, with a stop on the source's line wherever it cites one. */
export function AnswerText({
  paragraphs,
  sources,
  current,
  onPick,
}: {
  paragraphs: AnswerPart[][];
  sources: Map<number, Cited>;
  current: Choice | null;
  onPick: (choice: Choice, from: HTMLElement) => void;
}) {
  const line = sources.get(current?.marker ?? 0)?.line ?? 'all';
  return (
    <div className="space-y-5 text-[19px] leading-9 text-pretty md:text-[21px] md:leading-[38px]">
      {paragraphs.map((parts, index) => (
        <p key={index} className="whitespace-pre-line">
          {parts.map((part) => {
            if (part.markers.length === 0) return part.text;
            // The last word travels with its stop, so a number never starts a line.
            const split = Math.max(part.text.search(/\S+$/), 0);
            const here = part.key === current?.part?.key;
            const claim = here ? `on-${line} claim` : undefined;
            const known = part.markers.filter((marker) => sources.has(marker));
            return (
              <span key={part.key}>
                <span className={claim}>{part.text.slice(0, split)}</span>
                <span className="whitespace-nowrap">
                  <span className={claim}>{part.text.slice(split)}</span>
                  {/* Two or more documents behind one claim make an interchange. */}
                  <span
                    className={
                      known.length > 1 ? 'ml-1.5 inline-block rounded-2xl bg-ink px-0.5' : ''
                    }
                  >
                    {known.map((marker) => {
                      const source = sources.get(marker)!;
                      return (
                        <button
                          key={marker}
                          type="button"
                          aria-label={`Source ${source.label}: ${source.title}`}
                          aria-pressed={here && marker === current?.marker}
                          onClick={(event) => onPick({ marker, part }, event.currentTarget)}
                          className={`station on-${source.line} relative align-[1px] after:absolute after:-inset-x-1.5 after:-inset-y-3 after:content-[''] ${
                            known.length > 1 ? 'mx-px my-0.5' : 'ml-1'
                          }`}
                        >
                          {source.label}
                        </button>
                      );
                    })}
                  </span>
                </span>
              </span>
            );
          })}
        </p>
      ))}
    </div>
  );
}
