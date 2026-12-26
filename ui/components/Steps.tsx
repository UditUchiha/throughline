import type { SubQuestion } from '@/lib/agent-events';
import { formatSeconds, searchedPlace } from '@/lib/narrate';
import { formatTokens } from '@/lib/presentation';
import type { RunView, ToolCall } from '@/lib/run-state';

/** What the agent did, in the order it did it. */
export function Steps({ view }: { view: RunView }) {
  const steps: React.ReactNode[] = [];
  const running = view.status === 'streaming';

  if (view.resolvedQuestion) {
    steps.push(
      <>
        Read your question as a follow-up and rewrote it to stand alone:{' '}
        <q className="font-serif">{view.resolvedQuestion.resolved}</q>
      </>,
    );
  }

  // A session turn is this conversation; anything else was kept from an earlier one.
  const read = view.memory.filter((entry) => entry.direction === 'read');
  const recalled = read.filter((entry) => entry.kind !== 'session_turn');
  if (read.length > recalled.length) {
    steps.push(<>Looked back at the earlier questions in this conversation.</>);
  }
  if (recalled.length > 0) {
    steps.push(
      <>
        Recalled {recalled.length === 1 ? 'something' : `${recalled.length} things`} from earlier
        conversations:
        <ul className="mt-1 list-disc pl-5 text-graphite">
          {recalled.map((entry) => (
            <li key={entry.id}>{entry.text}</li>
          ))}
        </ul>
      </>,
    );
  }

  if (view.triage) {
    steps.push(
      view.triage.complexity === 'simple' ? (
        <>Judged it a simple question, so it ran one search.</>
      ) : (
        <>
          Judged it to need more than one search.{' '}
          <span className="text-graphite">{view.triage.reasoning}</span>
        </>
      ),
    );
  }

  const firstRound = view.toolCalls.filter((call) => call.hop === 0);
  if (firstRound.length > 0) {
    steps.push(
      <>
        {firstRound.length === 1
          ? 'Searched:'
          : `Ran ${firstRound.length} searches at the same time:`}
        <Searches calls={firstRound} subQuestions={view.subQuestions} running={running} />
      </>,
    );
  }

  view.reflections.forEach((reflection, index) => {
    const round = view.toolCalls.filter((call) => call.hop === index + 1);
    steps.push(
      reflection.gapFound && round.length > 0 ? (
        <>
          Checked what was still missing and searched again:
          <Searches calls={round} subQuestions={view.subQuestions} running={running} />
        </>
      ) : (
        <>Moved on to writing the answer.</>
      ),
    );
  });

  if (view.status === 'finished' && view.answer) {
    const cited = new Set(view.citations.map((citation) => citation.evidenceId)).size;
    steps.push(
      <>
        {view.answer.abstained
          ? 'Found nothing that answers the question, so said so instead of guessing.'
          : `Wrote the answer from ${cited} of the ${view.evidence.length} passages it read.`}
        <span className="mt-1 block text-sm text-graphite">
          {[
            view.models.length > 0 ? `Model: ${view.models.join(', ')}` : null,
            view.usage
              ? `${formatTokens(view.usage.inputTokens)} tokens in, ${formatTokens(view.usage.outputTokens)} out`
              : null,
            view.costUsd !== null ? `cost $${view.costUsd.toFixed(4)}` : null,
            view.latencyMs !== null ? formatSeconds(view.latencyMs) : null,
          ]
            .filter(Boolean)
            .join('; ')}
        </span>
      </>,
    );
  }

  const written = view.memory.filter((entry) => entry.direction === 'written');
  const facts = written.filter((entry) => entry.kind !== 'session_turn');
  if (written.length > facts.length) {
    steps.push(<>Kept this exchange, so a follow-up question can refer back to it.</>);
  }
  if (facts.length > 0) {
    steps.push(
      <>
        Remembered about you, for later conversations:
        <ul className="mt-1 list-disc pl-5 text-graphite">
          {facts.map((entry) => (
            <li key={entry.id}>{entry.text}</li>
          ))}
        </ul>
      </>,
    );
  }

  if (steps.length === 0) return null;

  return (
    <ol className="list-decimal space-y-3 pl-6 leading-relaxed text-ink marker:text-graphite">
      {steps.map((step, index) => (
        <li key={index} className="pl-1">
          {step}
        </li>
      ))}
    </ol>
  );
}

function Searches({
  calls,
  subQuestions,
  running,
}: {
  calls: ToolCall[];
  subQuestions: SubQuestion[];
  running: boolean;
}) {
  return (
    <ul className="mt-2 space-y-2">
      {calls.map((call) => {
        const planned = subQuestions.find((sq) => sq.id === call.subQuestionId);
        return (
          <li key={call.key} className="border-l-2 border-rule pl-3">
            <span className="font-serif">{planned?.text ?? call.input}</span>
            <span className="block text-sm text-graphite">
              in {searchedPlace(call.tool)}
              {', '}
              {call.error
                ? `failed: ${call.error}`
                : call.latencyMs === null
                  ? running
                    ? 'searching…'
                    : 'did not finish'
                  : `${call.evidenceIds.length} ${call.evidenceIds.length === 1 ? 'passage' : 'passages'}, ${formatSeconds(call.latencyMs)}`}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
