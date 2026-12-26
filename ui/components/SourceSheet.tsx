'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import type { Line } from '@/lib/lines';

/**
 * A source at the foot of a narrow screen, with the claim it was opened from kept in view above.
 * A popover, so Escape or a tap on the answer closes it and the answer stays usable behind it.
 */
export function SourceSheet({
  from,
  line,
  position,
  onStep,
  onClose,
  children,
}: {
  from: HTMLElement;
  line: Line;
  /** "Citation 2 of 10". */
  position: string;
  onStep: (by: 1 | -1) => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const sheet = useRef<HTMLElement>(null);

  useEffect(() => {
    const element = sheet.current;
    if (!element) return;
    if (!element.matches(':popover-open')) {
      element.showPopover();
      element.focus({ preventScroll: true });
    }
    element.scrollTop = 0;
    const box = from.getBoundingClientRect();
    const hidden = box.bottom + 24 - element.offsetTop;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (hidden > 0 || box.top < 0) {
      window.scrollBy({ top: hidden, behavior: still ? 'auto' : 'smooth' });
    }
  }, [from]);

  return (
    <section
      ref={sheet}
      popover="auto"
      role="dialog"
      aria-label="Source"
      tabIndex={-1}
      onToggle={(event) => event.newState === 'closed' && onClose()}
      className={`sheet on-${line} fixed inset-x-0 top-auto bottom-0 h-[52dvh] w-full overflow-y-auto border-t-8 border-line bg-ground px-5 pt-1 pb-6 text-ink focus:outline-none md:px-16`}
    >
      <div className="flex items-center gap-1">
        <span aria-live="polite" className="mr-auto text-base text-soft">
          {position}
        </span>
        <StepButton
          label="Previous citation"
          path="M12.5 3 L5.5 10 L12.5 17"
          onClick={() => onStep(-1)}
        />
        <StepButton
          label="Next citation"
          path="M7.5 3 L14.5 10 L7.5 17"
          onClick={() => onStep(1)}
        />
        <button
          type="button"
          onClick={() => sheet.current?.hidePopover()}
          className="ml-1.5 min-h-11 font-bold"
        >
          Close
        </button>
      </div>
      {children}
    </section>
  );
}

function StepButton({
  label,
  path,
  onClick,
}: {
  label: string;
  path: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="grid size-11 place-items-center"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        className="size-[22px] fill-none stroke-current stroke-3"
      >
        <path d={path} />
      </svg>
    </button>
  );
}
