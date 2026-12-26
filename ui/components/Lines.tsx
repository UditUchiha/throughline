import type { Evidence, KnownSource } from '@/lib/agent-events';
import type { Line } from '@/lib/lines';
import { isCorpusTool, searchedPlace, sourceName } from '@/lib/narrate';

const GLYPHS: Record<Line, React.ReactNode> = {
  mail: (
    <>
      <rect x="1.5" y="3.5" width="13" height="9.5" rx="1" />
      <path d="M2 4.5 L8 9 L14 4.5" />
    </>
  ),
  chat: (
    <path d="M8 2.5 C11.8 2.5 14.5 4.8 14.5 7.7 C14.5 10.6 11.8 12.9 8 12.9 C7.2 12.9 6.4 12.8 5.7 12.6 L2.6 14 L3.3 11.2 C2.2 10.3 1.5 9.1 1.5 7.7 C1.5 4.8 4.2 2.5 8 2.5 Z" />
  ),
  notes: (
    <>
      <path d="M3 1.5 L9.5 1.5 L13 5 L13 14.5 L3 14.5 Z" />
      <path d="M9.5 1.5 L9.5 5 L13 5" />
    </>
  ),
  all: <path d="M2.5 4 H13.5 M2.5 8 H13.5 M2.5 12 H13.5" strokeWidth="2" />,
};

/** The sign for a source. Its shape says the same as its colour. */
export function Badge({ line, label }: { line: Line; label?: string }) {
  return (
    <span
      className={`on-${line} grid size-[26px] flex-none place-items-center rounded-[5px] bg-line text-on-line`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="size-4 fill-none stroke-current stroke-[1.4]"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        {GLYPHS[line]}
      </svg>
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}

/** Where a passage came from, in words: a connector goes by its own name. */
export function placeOf({ source, tool }: Evidence): string {
  return isCorpusTool(tool) ? sourceName(source) : searchedPlace(tool);
}

/** Past this a notch is thinner than a pixel and says nothing. */
const MOST_NOTCHES = 200;

/**
 * A source as a stretch of line with a notch for every document. `read` is how many were read,
 * drawn first, or the places of the ones that were.
 */
export function Strip({
  line,
  count,
  read = 0,
  cited = 0,
  pitch = 3.8,
}: {
  line: KnownSource;
  count: number;
  read?: number | number[];
  cited?: number;
  pitch?: number;
}) {
  const isRead = (index: number) =>
    typeof read === 'number' ? index < read : read.includes(index);
  const notches = Math.min(typeof read === 'number' ? Math.max(count, read) : count, MOST_NOTCHES);
  return (
    <span
      aria-hidden="true"
      className={`strip on-${line}`}
      style={{ '--pitch': `${pitch}px` } as React.CSSProperties}
    >
      {Array.from({ length: notches }, (_, index) => (
        <i key={index} className={index < cited ? 'cited' : isRead(index) ? 'read' : undefined} />
      ))}
    </span>
  );
}
