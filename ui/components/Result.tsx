'use client';

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { KnownSource } from '@/lib/agent-events';
import { documentCounts, lineFor, lineLabel } from '@/lib/lines';
import { currentActivity } from '@/lib/narrate';
import { answerParts, citedEvidence, displayTitle, formatIsoDate } from '@/lib/passage';
import type { RunView } from '@/lib/run-state';
import { documentsRead, plural, runSteps, shortSeconds } from '@/lib/run-steps';
import { AnswerText, type Choice } from './AnswerText';
import { useAsk } from './AskProvider';
import { HowFound } from './HowFound';
import { Badge, placeOf, Strip } from './Lines';
import { FoundDocument, Passage } from './Passage';
import { RouteLine } from './RouteLine';
import { RunLine } from './RunLine';
import { RunMap } from './RunMap';
import { Sign } from './Sign';
import { SourceSheet } from './SourceSheet';

/** Wide enough for the sources to sit beside the answer: Tailwind's `lg`. */
const BESIDE = '(min-width: 64rem)';

function useBeside(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const media = window.matchMedia(BESIDE);
      media.addEventListener('change', changed);
      return () => media.removeEventListener('change', changed);
    },
    () => window.matchMedia(BESIDE).matches,
    () => true,
  );
}

export function Result({
  view,
  intro,
  stopped,
  actions,
  below,
  onStop,
}: {
  view: RunView;
  /** Opens the line of facts under the question, for an answer from the past. */
  intro?: string;
  /** Shown in place of an answer that is not coming, or not yet. */
  stopped?: ReactNode;
  actions?: ReactNode;
  below?: ReactNode;
  onStop?: () => void;
}) {
  const [tab, setTab] = useState<'answer' | 'found'>('answer');
  const streaming = view.status === 'streaming';
  const text = view.answer?.text ?? view.streamedText;
  const waiting = streaming && !text;

  // The page swaps layouts when a run starts, which drops focus to <body>.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);

  const arriving = useRef(waiting);
  // The answer takes the place of the map. Someone who had scrolled down to follow the run would
  // be left past it, so bring them back. Checked again when the run ends: the sources come in
  // then, and the browser can restore the old position.
  useLayoutEffect(() => {
    if (waiting || !arriving.current) return;
    arriving.current = streaming;
    window.scrollTo({ top: 0 });
  }, [waiting, streaming]);

  const long = view.question.length > 100;
  return (
    <article>
      <Sign className={waiting || stopped ? 'pb-5' : ''}>
        <h1
          ref={heading}
          tabIndex={-1}
          className={`heading pt-3 focus:outline-none md:pt-4 ${
            long
              ? 'max-w-[44ch] text-[25px] leading-7 md:text-[40px] md:leading-[44px]'
              : 'max-w-[24ch] text-[33px] leading-[35px] md:text-[60px] md:leading-[60px]'
          }`}
        >
          {view.question}
        </h1>
        {view.resolvedQuestion && (
          <p className="mt-2">
            Read as a follow-up: <strong>{view.resolvedQuestion.resolved}</strong>
          </p>
        )}
        {waiting && !stopped && (
          <div className="mt-4 flex min-h-[54px] items-center justify-between gap-4">
            <p className="flex flex-wrap items-baseline gap-x-6 gap-y-0.5">
              <span
                aria-hidden="true"
                className="heading text-[21px] leading-[25px] md:text-[26px]"
              >
                {currentActivity(view)}
              </span>
              <span className="text-base leading-[22px] text-sign-soft md:text-[17px]">
                {view.replay ? (
                  `${recordedOn(view.replay.capturedAt)}, with long waits shortened.`
                ) : (
                  <Elapsed since={view.startedAtMs ?? 0} />
                )}
              </span>
            </p>
            {onStop && (
              <button
                type="button"
                onClick={onStop}
                className="min-h-[46px] flex-none border-3 border-current px-5 font-bold"
              >
                Stop
              </button>
            )}
          </div>
        )}
        {!waiting && !stopped && (
          <>
            <p className="mt-3 text-base leading-[23px] text-sign-soft md:text-[17px]">
              {intro} {facts(view)}
            </p>
            <div role="group" aria-label="View" className="mt-4 -mb-px flex md:mt-5 md:-ml-[22px]">
              <Tab on={tab === 'answer'} onClick={() => setTab('answer')}>
                Answer
              </Tab>
              <Tab on={tab === 'found'} onClick={() => setTab('found')}>
                How it was found
              </Tab>
            </div>
          </>
        )}
      </Sign>

      {/* Stays mounted when the run ends, or a screen reader never hears that it did. */}
      <p role="status" className="sr-only">
        {waiting ? currentActivity(view) : view.status === 'finished' ? 'Answer ready' : ''}
      </p>

      <div className="wrap pt-6 md:pt-8">
        {stopped ||
          (waiting ? (
            <Working view={view} />
          ) : tab === 'found' ? (
            <HowFound view={view} linked={onStop !== undefined && !view.replay} />
          ) : (
            <Answer view={view} text={text} actions={actions} below={below} />
          ))}
      </div>
    </article>
  );
}

function Tab({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className="min-h-12 px-3.5 text-[17px] font-bold whitespace-nowrap aria-pressed:bg-ground aria-pressed:text-ink md:min-h-[54px] md:px-[22px] md:text-[19px]"
    >
      {children}
    </button>
  );
}

function recordedOn(capturedAt: string): string {
  return `Recorded on ${formatIsoDate(capturedAt.slice(0, 10))}`;
}

function facts(view: RunView): string {
  const cited = new Set(view.citations.map((citation) => citation.evidenceId)).size;
  const ran = `It ran ${plural(view.toolCalls.length, 'search', 'searches')}, read ${plural(
    documentsRead(view.evidence).length,
    'document',
  )} and cited ${cited || 'none'}${view.latencyMs === null ? '' : `, in ${shortSeconds(view.latencyMs).replace(/ s$/, ' seconds')}`}.`;
  if (!view.replay) return ran;
  return view.replay.reason === 'quota_exhausted'
    ? `The live model is out of quota for now, so this is a recording from ${formatIsoDate(view.replay.capturedAt.slice(0, 10))}. ${ran}`
    : `${recordedOn(view.replay.capturedAt)}. ${ran}`;
}

/** Its own component, so each tick re-renders this number and not every reader of the run. */
function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(since);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, []);
  return (
    <span className="tabular-nums">{(Math.max(now - since, 0) / 1000).toFixed(1)} seconds</span>
  );
}

const SOURCES: KnownSource[] = ['mail', 'chat', 'notes'];

/** The run as it happens: its map, and what it has read so far. */
function Working({ view }: { view: RunView }) {
  const { sources } = useAsk();
  const counts = documentCounts(sources);
  const steps = runSteps(view);
  const read = documentsRead(view.evidence);
  const total = SOURCES.reduce((sum, source) => sum + counts[source], 0);
  return (
    <>
      <section aria-label="What it is doing">
        <div className="hidden lg:block">
          <RunMap steps={steps} running />
        </div>
        <div className="lg:hidden">
          <RunLine steps={steps} running />
        </div>
      </section>
      <section
        aria-label="Documents it has read"
        className="sticky bottom-0 mt-8 border-t-4 border-ink bg-ground py-3 max-md:-mx-5 max-md:px-5 md:py-5 lg:static"
      >
        <p className="mb-2 text-base md:mb-4 md:text-lg">
          Read{' '}
          <strong>
            {read.length} of {total}
          </strong>{' '}
          documents.{' '}
          <span className="max-md:hidden">
            Every notch is one, and the tall ones have been read.
          </span>
        </p>
        <div className="grid gap-x-12 lg:grid-cols-3">
          {SOURCES.map((source) => {
            const found = read.filter((item) => lineFor(item.source) === source);
            return (
              <div key={source} className="min-w-0 max-lg:flex max-lg:items-center max-lg:gap-2.5">
                <div className="flex items-center gap-2.5">
                  <Badge line={source} />
                  <h2 className="heading text-2xl max-lg:sr-only">
                    {lineLabel(source, counts[source])}
                  </h2>
                </div>
                <div className="overflow-hidden lg:my-1.5">
                  <Strip line={source} count={counts[source]} read={found.length} />
                </div>
                <ul className="hidden lg:block">
                  {found.map((item) => (
                    <li key={item.evidenceId} className="fade truncate py-[3px] leading-[23px]">
                      {displayTitle(item.title)}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}

function Answer({
  view,
  text,
  actions,
  below,
}: {
  view: RunView;
  text: string;
  actions?: ReactNode;
  below?: ReactNode;
}) {
  const { sources: api } = useAsk();
  const counts = documentCounts(api);
  const citations = view.answer?.citations ?? view.citations;
  const cited = useMemo(
    () => citedEvidence(view.evidence, citations, text),
    [view.evidence, citations, text],
  );
  const sources = useMemo(
    () =>
      new Map(
        cited.map(({ marker, label, evidence }) => [
          marker,
          { label, line: lineFor(evidence.source), title: displayTitle(evidence.title) },
        ]),
      ),
    [cited],
  );
  const paragraphs = useMemo(() => answerParts(text), [text]);
  const read = documentsRead(view.evidence);
  const citedIds = new Set(cited.map((entry) => entry.evidence.evidenceId));
  const uncited = view.evidence.filter((item) => !citedIds.has(item.evidenceId));

  const host = useRef<HTMLDivElement>(null);
  const beside = useBeside();
  const [picked, setPicked] = useState<Choice | null>(null);
  // On a narrow screen a source opens in a sheet, and this is where it was opened from.
  const [sheetFor, setSheetFor] = useState<HTMLElement | null>(null);
  const firstPick = (marker: number): Choice => ({
    marker,
    part: paragraphs.flat().find((part) => part.markers.includes(marker)) ?? null,
  });
  // The list always has one source open. The sheet has none until it is asked for.
  const first = beside && cited.length > 0 ? firstPick(cited[0].marker) : null;
  const current = beside || sheetFor ? (picked ?? first) : null;
  const open = cited.find((entry) => entry.marker === current?.marker);
  const pick = (next: Choice, from: HTMLElement) => {
    setPicked(next);
    setSheetFor(beside ? null : from);
  };

  const citationsInOrder = paragraphs
    .flat()
    .flatMap((part) =>
      part.markers.filter((marker) => sources.has(marker)).map((marker) => `${part.key}:${marker}`),
    );
  const choice = `${current?.part?.key}:${current?.marker}`;
  const step = (by: 1 | -1) => {
    const stops = host.current?.querySelectorAll<HTMLElement>('button.station') ?? [];
    const next = (citationsInOrder.indexOf(choice) + by + stops.length) % stops.length;
    stops[next]?.click();
  };
  const passage = open && (
    <Passage key={choice} evidence={open.evidence} claim={current?.part?.claim ?? ''} />
  );

  return (
    <div ref={host} className="relative">
      <div className="grid gap-x-[72px] gap-y-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,456px)]">
        <section aria-label="Answer" className="fade min-w-0">
          <AnswerText paragraphs={paragraphs} sources={sources} current={current} onPick={pick} />
          {view.answer?.abstained && (
            <p className="mt-4 max-w-[62ch] text-lg text-soft">
              It searched and didn’t find this, so it says so instead of guessing.
            </p>
          )}
          <div className="mt-4 mb-6 flex flex-wrap gap-x-7 gap-y-1">
            <CopyAnswer text={text} />
            {actions}
          </div>
          {below}
        </section>

        {/* Stays beside whichever claim is being read, however long the answer is. */}
        <aside
          aria-label="Sources"
          className="lg:sticky lg:top-6 lg:max-h-[calc(100dvh-3rem)] lg:self-start lg:overflow-y-auto"
        >
          <h2 className="heading mb-2 text-2xl lg:sr-only">Sources</h2>
          <ol aria-live="polite">
            {cited.map((entry) => (
              <SourceRow
                key={entry.marker}
                label={entry.label}
                evidence={entry.evidence}
                open={beside && entry === open}
                onPick={(from) => pick(firstPick(entry.marker), from)}
              >
                {passage}
              </SourceRow>
            ))}
          </ol>
          <div className="mt-5 border-t-4 border-ink pt-4 lg:ml-[60px]">
            {SOURCES.map((source) => (
              <div key={source} className="flex items-center gap-3">
                <Badge line={source} />
                <Strip
                  line={source}
                  count={counts[source]}
                  read={read.filter((item) => lineFor(item.source) === source).length}
                  cited={
                    read.filter(
                      (item) => lineFor(item.source) === source && citedIds.has(item.evidenceId),
                    ).length
                  }
                  pitch={3.6}
                />
              </div>
            ))}
            {uncited.length > 0 && (
              <details className="mt-1.5">
                <summary className="list-none py-2.5 font-bold [&::-webkit-details-marker]:hidden">
                  <span className="link">
                    {cited.length > 0 ? 'Also read, not cited: ' : 'What it read: '}
                    {plural(uncited.length, 'document')}
                  </span>
                </summary>
                <ul>
                  {uncited.map((item) => (
                    <FoundDocument key={item.evidenceId} evidence={item} />
                  ))}
                </ul>
              </details>
            )}
          </div>
        </aside>
      </div>

      {open && <RouteLine host={host} line={lineFor(open.evidence.source)} choice={choice} />}
      {!beside && sheetFor && open && (
        <SourceSheet
          from={sheetFor}
          line={lineFor(open.evidence.source)}
          position={`Citation ${citationsInOrder.indexOf(choice) + 1} of ${citationsInOrder.length}`}
          onStep={step}
          onClose={() => setSheetFor(null)}
        >
          <div className="mt-0.5 mb-2 flex items-center gap-2.5">
            <span className="station here flex-none">{open.label}</span>
            <Badge line={lineFor(open.evidence.source)} label={placeOf(open.evidence)} />
            <span className="leading-[23px] font-bold">{displayTitle(open.evidence.title)}</span>
          </div>
          {passage}
        </SourceSheet>
      )}
    </div>
  );
}

/** One source in the list. Its passage opens in place only where the list is beside the answer. */
function SourceRow({
  label,
  evidence,
  open,
  onPick,
  children,
}: {
  label: number;
  evidence: RunView['evidence'][number];
  open: boolean;
  onPick: (from: HTMLElement) => void;
  children: ReactNode;
}) {
  const row = useRef<HTMLLIElement>(null);
  const shown = useRef(open);
  // Only for an opened row that is cut off, and only as far as it takes to show it.
  useEffect(() => {
    if (open && !shown.current) {
      row.current?.scrollIntoView({ block: 'nearest' });
    }
    shown.current = open;
  }, [open]);

  return (
    <li ref={row} className={`on-${lineFor(evidence.source)}`}>
      <button
        type="button"
        aria-current={open || undefined}
        onClick={(event) => onPick(event.currentTarget)}
        className="flex min-h-[52px] w-full items-center py-1 text-left focus-visible:-outline-offset-3"
      >
        <span aria-hidden="true" className="-mr-1 hidden h-2 w-[26px] flex-none bg-line lg:block" />
        <span className={`station flex-none ${open ? 'here' : ''}`}>{label}</span>
        <span className="mr-2.5 ml-3">
          <Badge line={lineFor(evidence.source)} label={placeOf(evidence)} />
        </span>
        <span className="text-lg leading-[23px] font-bold">{displayTitle(evidence.title)}</span>
      </button>
      {open && (
        <div className="fade mt-0.5 mb-3.5 ml-[60px] bg-tint px-[18px] pt-3.5 pb-2">{children}</div>
      )}
    </li>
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
      className="link min-h-11 font-bold"
    >
      {copied ? 'Copied' : 'Copy the answer'}
    </button>
  );
}
