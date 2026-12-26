'use client';

import { categoriesPresent } from '@/lib/examples';
import { categoryHint, categoryLabel } from '@/lib/presentation';
import { useAsk } from './AskProvider';

/** One question of each kind that is hard to answer from documents. Each uses a live answer. */
export function QuestionKinds() {
  const { examples, demo, ask } = useAsk();
  // Quick facts are not hard, and one is already on the board of recorded answers.
  const kinds = categoriesPresent(examples).filter((category) => category !== 'single-hop');
  if (demo || kinds.length === 0) return null;

  return (
    <section
      aria-labelledby="kinds"
      className="mt-14 grid gap-x-16 gap-y-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,3fr)]"
    >
      <h2 id="kinds" className="heading text-[28px] leading-8 md:text-[34px] md:leading-[39px]">
        Questions that are hard to answer from documents
      </h2>
      <ul>
        {kinds.map((category) => {
          const ofKind = examples.filter((example) => example.category === category);
          const example =
            ofKind.find(({ demoSlug, minHops }) => !demoSlug && minHops > 0) ??
            ofKind.find(({ demoSlug }) => !demoSlug) ??
            ofKind[0];
          return (
            <li
              key={category}
              className="grid gap-x-10 gap-y-1 border-t border-rule py-4 md:grid-cols-2"
            >
              <div>
                <h3 className="text-[19px] font-bold">{categoryLabel(category)}</h3>
                <p className="text-base leading-[23px] text-soft">{categoryHint(category)}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  ask(example.question);
                  window.scrollTo({ top: 0 });
                }}
                className="flex min-h-11 items-start text-left text-lg font-medium"
              >
                <span className="link">{example.question}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
