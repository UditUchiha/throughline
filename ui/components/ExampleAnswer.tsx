import type { Evidence } from '@/lib/agent-events';
import { SourceNote } from './SourceNote';

/** Taken from the recording of the featured question, so it shows exactly what an answer looks like. */
const PREVIEW_CLAIM =
  'Amara Chen owns the billing migration workstream that caused the Helios delay.';

const PREVIEW_SOURCE: Evidence = {
  evidenceId: 'preview',
  docId: 'chat.eng-helios.2026-02-18',
  source: 'chat',
  title: '#eng-helios — 2026-02-18',
  text:
    "# #eng-helios — 2026-02-18 Ravi Anand: Amara, you're driving that specific workstream, right? " +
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
        <SourceNote
          marker={1}
          evidence={PREVIEW_SOURCE}
          claims={[PREVIEW_CLAIM]}
          flash={null}
          expandable={false}
        />
      </div>
      <figcaption className="mt-6 text-sm text-graphite">
        What you get back: each claim, next to the message it came from.
      </figcaption>
    </figure>
  );
}
