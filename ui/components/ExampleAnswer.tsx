import type { Evidence } from '@/lib/agent-events';
import { Passage, SourceHeading } from './SourceNote';

/** Copied from the recording of the featured question; `Passage` trims it as it would live. */
const PREVIEW_CLAIM =
  'Amara Chen owns the billing migration workstream that blocked the Helios launch and caused its delay.';

const PREVIEW_SOURCE: Evidence = {
  evidenceId: 'preview',
  docId: 'chat.eng-helios.2026-02-18',
  source: 'chat',
  title: '#eng-helios — 2026-02-18',
  text:
    '# #eng-helios — 2026-02-18 Ravi Anand: Hey team, where are we tracking for the launch next month? ' +
    'Just reviewing the board. Amara Chen: Bad news on that front. The billing migration failed load ' +
    'testing at 4x expected volume. Ben Holt: Oof. Is that going to impact the target date? Amara Chen: ' +
    'Yeah, it means Helios cannot hit its 2026-03-10 date and will need to slip to 2026-04-21. Ravi ' +
    "Anand: That's a pretty big push, but better to catch it now than in production. Amara, you're " +
    'driving that specific workstream, right? ' +
    "Amara Chen: Yes, I own the billing migration workstream that is blocking the launch. I'm already " +
    "spinning up a fix with the infra team. Ben Holt: Sounds good. Let's update the roadmap docs and " +
    'notify leadership.',
  distance: 0,
  retrievedBy: 'preview',
  tool: 'chat_search',
};

export function ExampleAnswer() {
  return (
    <figure className="hidden lg:block lg:border-l lg:border-rule lg:pl-10" aria-hidden>
      <p className="font-serif text-xl leading-[1.65] text-ink">
        {PREVIEW_CLAIM.slice(0, -1)}
        <sup className="ml-0.5 font-sans text-[0.7em] font-semibold text-annotation">1</sup>.
      </p>
      <div className="mt-6">
        <SourceHeading label={1} evidence={PREVIEW_SOURCE} />
        <div className="mt-2 ml-7">
          <Passage evidence={PREVIEW_SOURCE} claim={PREVIEW_CLAIM} preview />
        </div>
      </div>
      <figcaption className="mt-6 text-sm text-graphite">
        What you get back: each claim, next to the message it came from.
      </figcaption>
    </figure>
  );
}
