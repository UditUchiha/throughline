'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { currentActivity, formatSeconds, processSummary } from '@/lib/narrate';
import { citedEvidence, claimsFor, formatIsoDate } from '@/lib/passage';
import type { RunView } from '@/lib/run-state';
import { SourceNote, UncitedSource } from './SourceNote';
import { Steps } from './Steps';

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

  const flashCount = useRef(0);
  // The page swaps layouts when a run starts, which drops focus to <body>.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  const [flash, setFlash] = useState<{ marker: number; nonce: number } | null>(null);
  const follow = (marker: number) => {
    flashCount.current += 1;
    setFlash({ marker, nonce: flashCount.current });
    document.getElementById(`source-${marker}`)?.focus({ preventScroll: true });
  };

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
        {streaming ? (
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
          <section
            aria-label="Answer"
            // With the timing under it, the column is too tall to pin without hiding its end.
            className={timing ? 'min-w-0' : 'lg:sticky lg:top-8 lg:self-start'}
          >
            <AnswerText text={text} labels={labels} onFollow={follow} />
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
            <aside aria-label="Sources" className="lg:border-l lg:border-rule lg:pl-10">
              <h2 className="sr-only">Sources</h2>
              {cited.length > 0 && (
                <div className="space-y-8">
                  {cited.map((entry) => (
                    <SourceNote
                      key={entry.marker}
                      marker={entry.marker}
                      label={entry.label}
                      evidence={entry.evidence}
                      claims={claimsFor(text, entry.marker)}
                      flash={flash?.marker === entry.marker ? flash.nonce : null}
                    />
                  ))}
                </div>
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

const MARKER_RUN = /((?:\s*\[\d+\])+)/g;

/** The answer as paragraphs, with each run of [n] markers set as footnote numbers. */
function AnswerText({
  text,
  labels,
  onFollow,
}: {
  text: string;
  labels: Map<number, number>;
  onFollow: (marker: number) => void;
}) {
  const paragraphs = text.split(/\n{2,}/).filter((paragraph) => paragraph.trim());

  return (
    <div className="space-y-5 font-serif text-xl leading-[1.65] text-ink">
      {paragraphs.map((paragraph, p) => (
        <p key={p} className="whitespace-pre-line">
          {(() => {
            const parts = paragraph.split(MARKER_RUN);
            return parts.map((part, index) => {
              if (index % 2 === 1) return null;
              const next = parts[index + 1];
              if (next === undefined) return part;
              // The last word travels with its footnote, so a number never starts a line.
              const split = part.search(/\S+$/);
              const lead = split === -1 ? part : part.slice(0, split);
              const word = split === -1 ? '' : part.slice(split);
              return (
                <span key={index}>
                  {lead}
                  <span className="whitespace-nowrap">
                    {word}
                    <Footnotes run={next} labels={labels} onFollow={onFollow} />
                  </span>
                </span>
              );
            });
          })()}
        </p>
      ))}
    </div>
  );
}

function Footnotes({
  run,
  labels,
  onFollow,
}: {
  run: string;
  labels: Map<number, number>;
  onFollow: (marker: number) => void;
}) {
  const markers = [...run.matchAll(/\[(\d+)\]/g)].map((match) => Number(match[1]));
  return (
    <sup className="ml-0.5 font-sans text-[0.7em] font-semibold">
      {markers.map((marker, i) => (
        <span key={marker}>
          {i > 0 && <span className="text-graphite">,</span>}
          {labels.has(marker) ? (
            <button
              type="button"
              onClick={() => onFollow(marker)}
              aria-label={`Source ${labels.get(marker)}`}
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
