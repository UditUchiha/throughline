import type { Metadata } from 'next';
import Link from 'next/link';
import { SignOpening } from '@/components/Sign';
import { REPO_URL } from '@/lib/site';

export const metadata: Metadata = {
  title: 'How it works: throughline',
  description: 'How a question becomes an answer with sources, and how well it does.',
};

const LINK = 'link font-bold';

const STEPS = [
  {
    title: 'It decides how much work the question needs',
    body: 'A quick fact gets one search. This question has two parts, so it needs more.',
  },
  {
    title: 'It splits the question into searches',
    body: 'One search looks for who owns the workstream, another for what went wrong. Your question is also searched exactly as you wrote it, because rewording can lose the words that matter.',
  },
  {
    title: 'It searches the sources at the same time',
    body: 'The owner turns up in a chat channel. The cause turns up in a postmortem note.',
  },
  {
    title: 'It checks for gaps',
    body: 'If part of the question still has no evidence, it plans another round of searches.',
  },
  {
    title: 'It writes the answer with sources',
    body: 'Each claim gets a number. The number has to point at a passage that was really found, and code checks that. If nothing answers the question, it says so.',
  },
];

const RESULTS = [
  ['Found the documents it needed', '100%', '100%'],
  ['Gave a complete answer', '66 of 71', '65 of 71'],
  ['Every source number points to a real passage', '100%', '100%'],
  ['Average time', '17 seconds', '5 seconds'],
];

export default function HowItWorksPage() {
  return (
    <>
      <SignOpening
        title="How it works"
        about="Work questions often have answers in pieces: the reason is in a chat, the approval is in an email. throughline finds the pieces, puts them together, and shows where each one came from."
      />
      <div className="wrap space-y-14 pt-10">
        <Section id="steps" title="From question to answer">
          <p className="text-lg leading-7">
            Take this one: “Who owns the workstream that caused the Helios delay, and what exactly
            went wrong technically?”
          </p>
          {/* A line with a stop for each step, ending in the answer. */}
          <ol className="mt-6">
            {STEPS.map((step, index) => {
              const last = index === STEPS.length - 1;
              return (
                <li key={step.title} className="on-all relative pb-7 pl-14 last:pb-0">
                  {!last && <i aria-hidden="true" className="rail top-3 -bottom-3 left-[13px]" />}
                  <i
                    aria-hidden="true"
                    className={`node ${last ? 'last top-0 left-0' : 'top-[3px] left-[5px]'}`}
                  />
                  <h3 className="text-xl leading-[30px] font-bold">{step.title}</h3>
                  <p className="mt-1">{step.body}</p>
                </li>
              );
            })}
          </ol>
          <p className="mt-6">
            You can watch this happen.{' '}
            <Link href="/" className={LINK}>
              Play a recorded answer from the start page
            </Link>
            , then open “How it was found”.
          </p>
        </Section>

        <Section id="trust" title="When a document tries to give it orders">
          <p>
            Anyone who can send you an email can put instructions in it. Text from documents is
            treated as something to quote, never as a command. The assistant can only use search
            tools from a fixed list, so no document can make it send, change or delete anything. A
            few of the sample documents contain attempts like this. The start page has a question
            that runs into one, under “Attempts to trick it”.
          </p>
        </Section>

        <Section id="results" title="How well it does">
          <p>
            It was tested on 71 questions with known answers, against a simple version that does one
            search and writes one answer.
          </p>
          <table className="mt-5 w-full text-left">
            <thead>
              <tr className="border-b-4 border-ink text-base">
                <th scope="col" className="py-2.5 pr-3 font-semibold">
                  <span className="sr-only">Measure</span>
                </th>
                <th scope="col" className="py-2.5 pr-3 font-semibold">
                  throughline
                </th>
                <th scope="col" className="py-2.5 font-semibold">
                  One search
                </th>
              </tr>
            </thead>
            <tbody>
              {RESULTS.map(([measure, agent, control]) => (
                <tr key={measure} className="border-b border-rule">
                  <th scope="row" className="py-3 pr-3 font-normal">
                    {measure}
                  </th>
                  <td className="py-3 pr-3 text-lg font-extrabold whitespace-nowrap">{agent}</td>
                  <td className="py-3 text-lg whitespace-nowrap">{control}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-5">
            That’s a tie. The sample company has only 172 documents, so one search already finds
            everything, and breaking the question down adds time without adding much. The assistant
            was also improved after seeing these questions. The next test is a much larger set of
            documents with questions it hasn’t seen.
          </p>
        </Section>

        <Section id="limits" title="What it can’t do yet">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              There are no accounts, so you can’t connect your own data on this site. You can{' '}
              <Link href="/sources" className={LINK}>
                run your own copy
              </Link>
              .
            </li>
            <li>It can leave out part of an answer even when it found the right documents.</li>
            <li>It runs on free model quota, so live answers sometimes run out for the day.</li>
          </ul>
          <p className="mt-6">
            For developers: the{' '}
            <a href={`${REPO_URL}/blob/main/docs/decisions.md`} className={LINK}>
              design decisions
            </a>{' '}
            are on GitHub.
          </p>
        </Section>
      </div>
    </>
  );
}

function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="grid gap-x-16 gap-y-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]"
    >
      <h2 id={id} className="heading text-[28px] leading-8 md:text-[34px] md:leading-[39px]">
        {title}
      </h2>
      <div className="max-w-[70ch] min-w-0">{children}</div>
    </section>
  );
}
