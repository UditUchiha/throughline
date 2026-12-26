'use client';

import { useEffect, useState, type RefObject } from 'react';
import type { Line } from '@/lib/lines';

/**
 * The line from the citation being looked at to its source in the list beside it. Both ends are
 * found by the state they already announce, `aria-pressed` and `aria-current`.
 */
export function RouteLine({
  host,
  line,
  choice,
}: {
  host: RefObject<HTMLElement | null>;
  line: Line;
  /** Changes with every pick, which draws the line again. */
  choice: string;
}) {
  const [path, setPath] = useState('');

  useEffect(() => {
    let frame = 0;
    const measure = () => {
      const box = host.current?.getBoundingClientRect();
      const stop = host.current?.querySelector('[aria-pressed="true"]')?.getBoundingClientRect();
      const row = host.current?.querySelector('[aria-current="true"]');
      const panel = row?.closest('aside')?.getBoundingClientRect();
      const target = row?.getBoundingClientRect();
      if (!box || !stop || !target || !panel || target.width === 0) return setPath('');

      const x = Math.round((stop.left + stop.right) / 2 - box.left);
      const y = Math.round(stop.bottom - box.top) + 3;
      const endX = Math.round(target.left - box.left);
      // The list scrolls inside its panel; a source scrolled out of it is met at the edge.
      const middle = Math.min(Math.max(target.top + 26, panel.top + 8), panel.bottom - 8);
      const endY = Math.round(middle - box.top);
      const down = endY < y ? -1 : 1;
      const corner = Math.min(14, Math.abs(endY - y) / 2);
      const turn = endX - 34;
      setPath(
        `M${x} ${y - 6} V${y - 6} L${x + 6} ${y} H${turn - corner} L${turn} ${y + down * corner} V${
          endY - down * corner
        } L${turn + corner} ${endY} H${endX + 3}`,
      );
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    schedule();
    void document.fonts.ready.then(schedule);
    const sizes = new ResizeObserver(schedule);
    if (host.current) sizes.observe(host.current);
    // Capturing, because the list scrolls on its own.
    window.addEventListener('scroll', schedule, { capture: true, passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      window.removeEventListener('scroll', schedule, { capture: true });
      window.removeEventListener('resize', schedule);
    };
  }, [host, choice]);

  if (!path) return null;
  return (
    <svg
      aria-hidden="true"
      className={`on-${line} pointer-events-none absolute inset-0 hidden size-full overflow-visible lg:block`}
    >
      <path key={choice} d={path} pathLength={1} className="track draw [stroke-width:6]" />
    </svg>
  );
}
