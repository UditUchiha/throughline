'use client';

import { sourceName } from '@/lib/narrate';
import { sameQuestion } from '@/lib/examples';
import { RECORDINGS } from '@/lib/recordings';
import { useAsk } from './AskProvider';
import { Badge } from './Lines';

const COLUMNS = 'lg:grid-cols-[18px_minmax(0,1fr)_250px_104px_92px_62px] lg:gap-x-5';

/** Recorded answers as a departures board. Every figure comes from the recording. */
export function RecordedBoard({ title, short = false }: { title: string; short?: boolean }) {
  const { play, view } = useAsk();
  const rows = RECORDINGS.filter(({ question }) => !sameQuestion(question, view.question));
  return (
    <section aria-labelledby="recorded">
      <h2 id="recorded" className="heading text-[28px] leading-8 md:text-[34px] md:leading-10">
        {title}
      </h2>
      <p className="mt-1 text-base text-soft">
        These start at once, even while the server is waking up, and don’t use up your live
        questions.
      </p>
      <div className="mt-4 bg-black px-5 py-1 text-white max-md:-mx-5 md:px-7 md:pt-2 md:pb-2.5">
        <div
          aria-hidden="true"
          className={`hidden pt-2.5 pb-2 text-base leading-[22px] text-board-soft lg:grid ${COLUMNS}`}
        >
          <span />
          <span>Question</span>
          <span>Why it’s here</span>
          <span>Answer from</span>
          <span>Read</span>
          <span className="text-right">Time</span>
        </div>
        <ul>
          {rows.slice(0, short ? 3 : undefined).map((recording) => (
            <li key={recording.slug} className="border-board-rule not-first:border-t lg:border-t">
              <button
                type="button"
                onClick={() => {
                  play(recording);
                  window.scrollTo({ top: 0 });
                }}
                className={`group grid w-full grid-cols-[18px_minmax(0,1fr)] gap-x-3 py-3.5 text-left focus-visible:outline-offset-0 ${COLUMNS}`}
              >
                <svg aria-hidden="true" viewBox="0 0 14 14" className="mt-1 size-[18px]">
                  <path d="M2 0.5 L13 7 L2 13.5 Z" className="fill-mark" />
                </svg>
                <span className="line-clamp-2 text-lg leading-6 font-semibold underline-offset-4 group-hover:underline lg:text-[19px] lg:leading-[26px]">
                  {recording.question}
                </span>
                <span className="hidden pt-0.5 text-base leading-[23px] text-board-soft lg:block">
                  {recording.label}
                </span>
                {/* On a phone these three share one row under the question. */}
                <span className="col-start-2 mt-2 flex items-center gap-1.5 lg:contents">
                  <span
                    className={`gap-1.5 lg:flex ${recording.from.length > 0 ? 'flex' : 'hidden'}`}
                  >
                    {recording.from.map((source) => (
                      <Badge key={source} line={source} label={sourceName(source)} />
                    ))}
                    {recording.from.length === 0 && (
                      <span className="text-base text-board-soft">nothing</span>
                    )}
                  </span>
                  <span className="text-base text-board-soft not-first:ml-0.5 lg:ml-0 lg:text-[19px] lg:text-white">
                    {recording.documents}
                    <span className="lg:sr-only"> documents read</span>
                  </span>
                  <span className="ml-auto text-right text-lg font-bold text-mark lg:text-[19px]">
                    {recording.seconds} s
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
