'use client';

import Link from 'next/link';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { currentActivity, formatSeconds, processSummary } from '@/lib/narrate';
import { answerParts, citedEvidence, formatIsoDate, type AnswerPart } from '@/lib/passage';
import type { RunView } from '@/lib/run-state';
import { Passage, SourceHeading, UncitedSource } from './SourceNote';
import { SourceSheet } from './SourceSheet';
import { Steps } from './Steps';

/** The citation being looked at: a source, and the claim it was opened from. */
interface Choice {
  marker: number;
  part: AnswerPart | null;
}

/** Wide enough for the sources to sit beside the answer: Tailwind's `lg`. */
const BESIDE = '(min-width: 64rem)';

export function Result({
  view,
  onNewConversation,
  timing,
}: {
  view: RunView;
  /** Absent for a past answer, which has no conversation to go on with. */
  onNewConversation?: () => void;
  /** Set for a past answer; sits under it, beside the sources. */
  timing?: ReactNode;
}) {
  const streaming = view.status === 'streaming';
  const text = view.answer?.text ?? view.streamedText;
  const citations = view.answer?.citations ?? view.citations;

  const cited = useMemo(
    () => citedEvidence(view.evidence, citations, text),
    [view.evidence, citations, text],
  );
  const labels = useMemo(() => new Map(cited.map((entry) => [entry.marker, entry.label])), [cited]);
  const uncited = useMemo(() => {
    const citedIds = new Set(cited.map((entry) => entry.evidence.evidenceId));
    return view.evidence.filter((item) => !citedIds.has(item.evidenceId));
  }, [view.evidence, cited]);

  // The page swaps layouts when a run starts, which drops focus to <body>.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);

  const waiting = streaming && !text;
  const arriving = useRef(waiting);
  const answer = useRef<HTMLElement>(null);
  // The answer takes the place of the live steps. Someone who had scrolled down to follow
  // those would be left past it, so bring them back, unless they are typing. Checked again when
  // the run ends: the sources come in then, and the browser can restore the old position.
  useLayoutEffect(() => {
    if (waiting || !arriving.current) return;
    arriving.current = streaming;
    const top = answer.current?.getBoundingClientRect().top ?? 0;
    if (top >= 0 && top < window.innerHeight * 0.8) return;
    if (document.activeElement instanceof HTMLTextAreaElement) return;
    answer.current?.scrollIntoView({ block: 'start' });
  }, [waiting, streaming]);

  const paragraphs = useMemo(() => answerParts(text), [text]);
  const [picked, setPicked] = useState<Choice | null>(null);
  // Where the source opens for this pick; null while it opens in the column beside the answer.
  const [sheetFor, setSheetFor] = useState<HTMLElement | null>(null);
  const firstPick = (marker: number): Choice => ({
    marker,
    part: paragraphs.flat().find((part) => part.markers.includes(marker)) ?? null,
  });
  const current = picked ?? (cited.length > 0 ? firstPick(cited[0].marker) : null);
  const open = cited.find((entry) => entry.marker === current?.marker);
  const pick = (next: Choice, from: HTMLElement) => {
    setPicked(next);
    setSheetFor(window.matchMedia(BESIDE).matches ? null : from);
  };
  const passage = open && (
    <Passage
      key={`${open.marker}:${current?.part?.key}`}
      evidence={open.evidence}
      claim={current?.part?.claim ?? ''}
    />
  );

  return (
    <article className="mt-12">
      <header className="max-w-[62ch]">
        <h1
          ref={heading}
          tabIndex={-1}
          className="font-serif text-3xl leading-tight text-balance text-ink focus:outline-none sm:text-4xl"
        >
          {view.question}
        </h1>
        {view.resolvedQuestion && (
          <p className="mt-2 text-graphite">
            Read as a follow-up:{' '}
            <span className="font-serif text-ink">{view.resolvedQuestion.resolved}</span>
          </p>
        )}
        {view.replay && (
          <p className="mt-2 text-sm text-graphite">
            {view.replay.reason === 'quota_exhausted'
              ? 'The live model is out of quota for now, so this is a recorded answer'
              : 'A recorded answer, replayed without calling a model'}
            {`, from ${formatIsoDate(view.replay.capturedAt.slice(0, 10))}.`}
          </p>
        )}
      </header>

      {/* Stays mounted when the run ends, or a screen reader never hears that it did. */}
      <p role="status" className="sr-only">
        {streaming ? currentActivity(view) : view.status === 'finished' ? 'Answer ready' : ''}
      </p>

      <section aria-label="How it answered" className="mt-6 max-w-[62ch]">
        {waiting ? (
          <>
            <p className="text-graphite" aria-hidden="true">
              <span className="working mr-2 text-annotation">●</span>
              {currentActivity(view)}… <Elapsed since={view.startedAtMs ?? 0} />
            </p>
            <div className="mt-5">
              <Steps view={view} />
            </div>
          </>
        ) : view.runId === null ? null : (
          <details className="group">
            <summary className="list-none text-graphite [&::-webkit-details-marker]:hidden">
              {processSummary(view)}{' '}
              <span className="font-semibold whitespace-nowrap text-annotation underline-offset-4 group-hover:underline">
                <span className="group-open:hidden">Show the steps</span>
                <span className="hidden group-open:inline">Hide the steps</span>
              </span>
            </summary>
            <div className="mt-5">
              <Steps view={view} />
            </div>
          </details>
        )}
      </section>

      {text ? (
        <div className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,62ch)_minmax(0,1fr)] lg:gap-16">
          <section ref={answer} aria-label="Answer" className="min-w-0 scroll-mt-8">
            <AnswerText
              paragraphs={paragraphs}
              labels={labels}
              current={current}
              inSheet={sheetFor !== null}
              onPick={pick}
            />
            {view.answer?.abstained && (
              <p className="mt-4 text-graphite">
                It searched and didn’t find this, so it says so instead of guessing.
              </p>
            )}
            {!streaming && (
              <div className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm font-semibold">
                <CopyAnswer text={text} />
                {onNewConversation && !view.replay && view.status === 'finished' && (
                  <Link
                    href={`/history/${view.runId}`}
                    className="text-annotation underline-offset-4 hover:underline"
                  >
                    See how long each step took
                  </Link>
                )}
                {onNewConversation && (
                  <button
                    type="button"
                    onClick={onNewConversation}
                    className="text-annotation underline-offset-4 hover:underline"
                  >
                    Start a new conversation
                  </button>
                )}
              </div>
            )}
            {timing}
          </section>

          {(cited.length > 0 || uncited.length > 0) && (
            // Stays beside whichever claim is being read, however long the answer is.
            <aside
              aria-label="Sources"
              className="lg:sticky lg:top-8 lg:max-h-[calc(100dvh-4rem)] lg:self-start lg:overflow-y-auto lg:border-l lg:border-rule lg:pl-10"
            >
              <h2 className="sr-only">Sources</h2>
              {cited.length > 0 && (
                <ol aria-live="polite" className="divide-y divide-rule">
                  {cited.map((entry) => (
                    <SourceRow
                      key={entry.marker}
                      open={entry === open}
                      onPick={(from) => pick(firstPick(entry.marker), from)}
                      heading={<SourceHeading label={entry.label} evidence={entry.evidence} />}
                    >
                      {passage}
                    </SourceRow>
                  ))}
                </ol>
              )}
              {uncited.length > 0 && !streaming && (
                <details className="group mt-10">
                  <summary className="list-none text-sm font-semibold text-annotation underline-offset-4 hover:underline [&::-webkit-details-marker]:hidden">
                    {cited.length > 0
                      ? `Also read, but not cited (${uncited.length})`
                      : `What it read (${uncited.length})`}
                  </summary>
                  <ul className="mt-2 divide-y divide-rule">
                    {uncited.map((item) => (
                      <UncitedSource key={item.evidenceId} evidence={item} />
                    ))}
                  </ul>
                </details>
              )}
            </aside>
          )}
        </div>
      ) : (
        timing
      )}
      {sheetFor && open && (
        <SourceSheet from={sheetFor} onClose={() => setSheetFor(null)}>
          <SourceHeading label={open.label} evidence={open.evidence} />
          <div className="mt-3">{passage}</div>
        </SourceSheet>
      )}
    </article>
  );
}

/** Its own component, so each tick re-renders this number and not every reader of the run. */
function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(since);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, []);
  return <>{formatSeconds(Math.max(now - since, 0))}</>;
}

/** One source in the list. Its passage opens in place only where the list is beside the answer. */
function SourceRow({
  open,
  onPick,
  heading,
  children,
}: {
  open: boolean;
  onPick: (from: HTMLElement) => void;
  heading: ReactNode;
  children: ReactNode;
}) {
  const row = useRef<HTMLLIElement>(null);
  const shown = useRef(open);
  // Only for an opened row that is cut off, and only as far as it takes to show it.
  useEffect(() => {
    if (open && !shown.current && window.matchMedia(BESIDE).matches) {
      row.current?.scrollIntoView({ block: 'nearest' });
    }
    shown.current = open;
  }, [open]);

  return (
    <li ref={row} className="py-3 first:pt-0">
      <button
        type="button"
        aria-current={open || undefined}
        onClick={(event) => onPick(event.currentTarget)}
        className="block min-h-11 w-full text-left"
      >
        {heading}
      </button>
      {open && <div className="mt-2 ml-7 hidden lg:block">{children}</div>}
    </li>
  );
}

/** The answer as paragraphs, with each run of [n] markers set as footnote numbers. */
function AnswerText({
  paragraphs,
  labels,
  current,
  inSheet,
  onPick,
}: {
  paragraphs: AnswerPart[][];
  labels: Map<number, number>;
  current: Choice | null;
  inSheet: boolean;
  onPick: (pick: Choice, from: HTMLElement) => void;
}) {
  return (
    <div className="space-y-5 font-serif text-xl leading-[1.65] text-ink">
      {paragraphs.map((parts, p) => (
        <p key={p} className="whitespace-pre-line">
          {parts.map((part) => {
            if (part.markers.length === 0) return part.text;
            // The last word travels with its footnote, so a number never starts a line.
            const split = part.text.search(/\S+$/);
            // On a phone nothing is open until a number is tapped, so nothing is underlined.
            const claim =
              part.key === current?.part?.key
                ? `underline decoration-annotation decoration-2 underline-offset-[0.25em] ${inSheet ? '' : 'max-lg:no-underline'}`
                : undefined;
            return (
              <span key={part.key}>
                <span className={claim}>{part.text.slice(0, Math.max(split, 0))}</span>
                <span className="whitespace-nowrap">
                  <span className={claim}>{part.text.slice(Math.max(split, 0))}</span>
                  <Footnotes
                    markers={part.markers}
                    labels={labels}
                    current={part.key === current?.part?.key ? current.marker : null}
                    onPick={(marker, from) => onPick({ marker, part }, from)}
                  />
                </span>
              </span>
            );
          })}
        </p>
      ))}
    </div>
  );
}

function Footnotes({
  markers,
  labels,
  current,
  onPick,
}: {
  markers: number[];
  labels: Map<number, number>;
  current: number | null;
  onPick: (marker: number, from: HTMLElement) => void;
}) {
  return (
    <sup className="ml-0.5 font-sans text-[0.7em] font-semibold">
      {markers.map((marker, i) => (
        <span key={marker}>
          {i > 0 && <span className="text-graphite">,</span>}
          {labels.has(marker) ? (
            <button
              type="button"
              onClick={(event) => onPick(marker, event.currentTarget)}
              aria-label={`Source ${labels.get(marker)}`}
              aria-pressed={marker === current}
              className="relative px-0.5 leading-[1.3] text-annotation after:absolute after:-inset-x-1.5 after:-inset-y-2.5 after:content-[''] hover:underline"
            >
              {labels.get(marker)}
            </button>
          ) : (
            <span className="px-0.5 text-graphite">{marker}</span>
          )}
        </span>
      ))}
    </sup>
  );
}

function CopyAnswer({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
      className="text-annotation underline-offset-4 hover:underline"
    >
      {copied ? 'Copied' : 'Copy the answer'}
    </button>
  );
}
