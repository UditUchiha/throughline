'use client';

import { useState } from 'react';
import type { ExampleQuestion } from '@/lib/api';
import { categoriesPresent, isFeaturedQuestion, pickSpread, sameQuestion } from '@/lib/examples';
import { listWords, sourceName } from '@/lib/narrate';
import { categoryHint, categoryLabel } from '@/lib/presentation';
import { useAsk } from './AskProvider';

const RECORDED = 'recorded';
const SHORT_LIST = 6;

interface Item {
  key: string;
  question: string;
  note?: string;
  replay: boolean;
}

/** Starter questions, grouped by what each one shows. Recorded ones come first: they never fail. */
export function QuestionPicker() {
  const { examples, demoRuns, demo, busy, ask } = useAsk();
  const [picked, setPicked] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const tabs = [
    ...(demoRuns.length > 0 ? [RECORDED] : []),
    ...(demo ? [] : categoriesPresent(examples)),
  ];
  const active = picked !== null && tabs.includes(picked) ? picked : tabs[0];
  if (active === undefined) return null;

  const items: Item[] =
    active === RECORDED
      ? [...demoRuns]
          .sort(
            (a, b) =>
              Number(isFeaturedQuestion(b.question)) - Number(isFeaturedQuestion(a.question)),
          )
          .map((run) => ({ key: run.slug, question: run.question, note: run.label, replay: true }))
      : examples.filter((example) => example.category === active).map(liveItem);
  const shown = showAll ? items : items.slice(0, SHORT_LIST);

  return (
    <section aria-labelledby="questions-heading" className="mt-14">
      <h2 id="questions-heading" className="font-serif text-2xl text-ink">
        Questions to try
      </h2>
      <div role="group" aria-label="Kind of question" className="mt-4 flex flex-wrap gap-2">
        {tabs.map((tab) => (
          <button
            key={tab}
            type="button"
            aria-pressed={tab === active}
            onClick={() => {
              setPicked(tab);
              setShowAll(false);
            }}
            className="rounded-full border border-rule bg-sheet px-3.5 py-1.5 text-sm font-semibold text-ink hover:border-ink aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-paper"
          >
            {tab === RECORDED ? 'Start here' : categoryLabel(tab)}
          </button>
        ))}
      </div>
      <p className="mt-4 max-w-[62ch] text-graphite">
        {active === RECORDED
          ? 'Real answers recorded earlier. They play back step by step and don’t use up your live questions.'
          : categoryHint(active)}
      </p>
      <QuestionGrid items={shown} disabled={busy} onPick={ask} />
      {items.length > SHORT_LIST && (
        <button
          type="button"
          onClick={() => setShowAll((value) => !value)}
          className="mt-4 text-sm font-semibold text-annotation underline-offset-4 hover:underline"
        >
          {showAll ? 'Show fewer' : `Show all ${items.length}`}
        </button>
      )}
    </section>
  );
}

/** Under an answer, so there is always an obvious next thing to do. */
export function TryNext() {
  const { examples, demoRuns, demo, busy, view, ask } = useAsk();
  if (busy) return null;

  const all: Item[] = demo
    ? demoRuns.map((run) => ({
        key: run.slug,
        question: run.question,
        note: run.label,
        replay: true,
      }))
    : pickSpread(examples).map(liveItem);
  const items = all.filter((item) => !sameQuestion(item.question, view.question)).slice(0, 3);
  if (items.length === 0) return null;

  return (
    <section aria-labelledby="next-heading" className="mt-10">
      <h2 id="next-heading" className="font-semibold text-ink">
        Or try one of these
      </h2>
      <QuestionGrid items={items} disabled={busy} onPick={ask} single />
    </section>
  );
}

function liveItem(example: ExampleQuestion): Item {
  const names = example.requiredSources.map(sourceName);
  return {
    key: example.id,
    question: example.question,
    note: names.length > 0 ? `Answer is in ${listWords(names)}` : 'Not covered by any document',
    replay: false,
  };
}

function QuestionGrid({
  items,
  disabled,
  onPick,
  single = false,
}: {
  items: Item[];
  disabled: boolean;
  onPick: (question: string, replay: boolean) => void;
  single?: boolean;
}) {
  return (
    <ul className={`mt-3 grid gap-x-10 ${single ? '' : 'md:grid-cols-2'}`}>
      {items.map((item) => (
        <li key={item.key} className="border-t border-rule">
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              onPick(item.question, item.replay);
              window.scrollTo({ top: 0 });
            }}
            className="group flex h-full w-full flex-col py-3 text-left disabled:opacity-50"
          >
            <span className="line-clamp-3 font-serif text-lg leading-snug text-ink group-hover:text-annotation">
              {item.question}
            </span>
            {item.note && <span className="mt-1 block text-sm text-graphite">{item.note}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}
