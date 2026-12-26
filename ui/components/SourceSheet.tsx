'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/**
 * A source at the foot of a narrow screen, with the claim it was opened from kept in view above.
 * A popover, so Escape or a tap on the answer closes it and the answer stays usable behind it.
 */
export function SourceSheet({
  from,
  onClose,
  children,
}: {
  from: HTMLElement;
  onClose: () => void;
  children: ReactNode;
}) {
  const sheet = useRef<HTMLElement>(null);

  useEffect(() => {
    const element = sheet.current;
    if (!element) return;
    element.showPopover();
    element.focus({ preventScroll: true });
    const hidden = from.getBoundingClientRect().bottom + 24 - element.offsetTop;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (hidden > 0) window.scrollBy({ top: hidden, behavior: still ? 'auto' : 'smooth' });
  }, [from]);

  return (
    <section
      ref={sheet}
      popover="auto"
      role="dialog"
      aria-label="Source"
      tabIndex={-1}
      onToggle={(event) => event.newState === 'closed' && onClose()}
      className="sheet fixed inset-x-0 top-auto bottom-0 max-h-[55dvh] w-full overflow-y-auto border-t border-graphite bg-sheet px-5 pt-3 pb-8 text-ink focus:outline-none"
    >
      <button
        type="button"
        onClick={() => sheet.current?.hidePopover()}
        className="float-right -mt-1 -mr-2 ml-3 min-h-11 px-2 text-sm font-semibold text-annotation"
      >
        Close
      </button>
      <div className="pt-1.5">{children}</div>
    </section>
  );
}
