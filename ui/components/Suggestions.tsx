'use client';

import { useState } from 'react';
import type { DemoRun, ExampleQuestion } from '@/lib/api';
import {
  FEATURED_QUESTION,
  featuredRecording,
  groupByCategory,
  isFeaturedQuestion,
  pickSpread,
} from '@/lib/examples';
import type { Evidence } from '@/lib/agent-events';
import { categoryLabel } from '@/lib/presentation';
import { SourceNote } from './SourceNote';

export function Featured({
  demoRuns,
  replay,
  disabled,
  onAsk,
}: {
  demoRuns: DemoRun[];
  replay: boolean;
  disabled: boolean;
  onAsk: (question: string, replay: boolean) => void;
}) {
  const recording = featuredRecording(demoRuns);
  if (replay && !recording) return null;

  return (
    <section
      aria-labelledby="featured-heading"
      className="grid gap-12 lg:grid-cols-[minmax(0,62ch)_minmax(0,1fr)] lg:gap-16"
    >
      <div>
        <h2 id="featured-heading" className="text-sm font-semibold text-graphite">
          Start with this one
        </h2>
        <p className="mt-2 font-serif text-2xl leading-snug text-ink">{FEATURED_QUESTION}</p>
        <p className="mt-3 leading-relaxed text-graphite">
          The owner is named in a chat thread. What went wrong is written up in a postmortem note.
          Neither document has both halves, so a single search can’t answer it.
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          {recording && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onAsk(FEATURED_QUESTION, true)}
              className="h-10 rounded-md bg-annotation px-4 text-sm font-semibold text-on-annotation disabled:opacity-40"
            >
              Play the recorded answer
            </button>
          )}
          {!replay && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onAsk(FEATURED_QUESTION, false)}
              className="h-10 rounded-md border border-ink px-4 text-sm font-semibold text-ink hover:bg-ink hover:text-paper disabled:opacity-40"
            >
              Ask it live
            </button>
          )}
        </div>
      </div>
      <Preview />
    </section>
  );
}

/** Taken from the recording of the featured question, so it shows exactly what an answer looks like. */
const PREVIEW_CLAIM =
  'Amara Chen owns the billing migration workstream that caused the Helios delay.';

const PREVIEW_SOURCE: Evidence = {
  evidenceId: 'preview',
  docId: 'chat.eng-helios.2026-02-18',
  source: 'chat',
  title: '#eng-helios — 2026-02-18',
  text:
    '# #eng-helios — 2026-02-18 Ravi Anand: Hey team, where are we tracking for the launch next month? ' +
    'Amara Chen: Bad news on that front. The billing migration failed load testing at 4x expected volume. ' +
    'Ben Holt: Oof. Is that going to impact the target date?',
  distance: 0,
  retrievedBy: 'preview',
  tool: 'chat_search',
};

function Preview() {
  return (
    <figure className="hidden lg:block lg:border-l lg:border-rule lg:pl-10" aria-hidden>
      <p className="font-serif text-xl leading-[1.65] text-ink">
        {PREVIEW_CLAIM.slice(0, -1)}
        <sup className="ml-0.5 font-sans text-[0.7em] font-semibold text-annotation">2</sup>.
      </p>
      <div className="mt-6">
        <SourceNote
          marker={2}
          evidence={PREVIEW_SOURCE}
          claims={[PREVIEW_CLAIM]}
          flash={null}
          expandable={false}
        />
      </div>
      <figcaption className="mt-6 text-sm text-graphite">
        From the recorded answer: one sentence, and the chat message it rests on.
      </figcaption>
    </figure>
  );
}

export function Suggestions({
  examples,
  demoRuns,
  replay,
  disabled,
  onAsk,
}: {
  examples: ExampleQuestion[];
  demoRuns: DemoRun[];
  replay: boolean;
  disabled: boolean;
  onAsk: (question: string, replay: boolean) => void;
}) {
  const [showAll, setShowAll] = useState(false);

  if (replay) {
    const recordings = demoRuns.filter((run) => !isFeaturedQuestion(run.question));
    if (recordings.length === 0) return null;
    return (
      <section aria-labelledby="suggestions-heading">
        <h2 id="suggestions-heading" className="text-sm font-semibold text-graphite">
          Other recorded answers
        </h2>
        <QuestionList
          items={recordings.map((run) => ({
            key: run.slug,
            question: run.question,
            note: run.label,
          }))}
          disabled={disabled}
          onPick={(question) => onAsk(question, true)}
        />
      </section>
    );
  }

  const rest = examples.filter((example) => !isFeaturedQuestion(example.question));
  if (rest.length === 0) return null;
  const toItem = (example: ExampleQuestion, withNote: boolean) => ({
    key: example.id,
    question: example.question,
    note: withNote ? categoryLabel(example.category) : undefined,
  });

  return (
    <section aria-labelledby="suggestions-heading">
      <h2 id="suggestions-heading" className="text-sm font-semibold text-graphite">
        Other questions to try
      </h2>

      {showAll ? (
        groupByCategory(rest).map((group) => (
          <div key={group.category} className="mt-6">
            <h3 className="font-semibold text-ink">{categoryLabel(group.category)}</h3>
            <QuestionList
              items={group.questions.map((example) => toItem(example, false))}
              disabled={disabled}
              onPick={(question) => onAsk(question, false)}
            />
          </div>
        ))
      ) : (
        <QuestionList
          items={pickSpread(rest).map((example) => toItem(example, true))}
          disabled={disabled}
          onPick={(question) => onAsk(question, false)}
        />
      )}

      <button
        type="button"
        onClick={() => setShowAll((value) => !value)}
        className="mt-4 text-sm font-semibold text-annotation underline-offset-4 hover:underline"
      >
        {showAll ? 'Show fewer' : `Show all ${rest.length} questions`}
      </button>
    </section>
  );
}

function QuestionList({
  items,
  disabled,
  onPick,
}: {
  items: { key: string; question: string; note?: string }[];
  disabled: boolean;
  onPick: (question: string) => void;
}) {
  return (
    <ul className="mt-2 divide-y divide-rule border-y border-rule">
      {items.map((item) => (
        <li key={item.key}>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onPick(item.question)}
            className="group w-full py-3 text-left disabled:opacity-50"
          >
            <span className="block font-serif text-lg leading-snug text-ink group-hover:text-annotation">
              {item.question}
            </span>
            {item.note && <span className="mt-0.5 block text-sm text-graphite">{item.note}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}
