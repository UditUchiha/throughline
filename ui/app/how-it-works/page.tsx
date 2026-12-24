import type { Metadata } from 'next';
import Link from 'next/link';
import { REPO_URL } from '@/lib/site';

export const metadata: Metadata = {
  title: 'How it works: throughline',
  description: 'How a question becomes an answer with sources, and how well it does.',
};

const link = 'font-semibold text-annotation underline-offset-4 hover:underline';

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
    <div className="mt-6 max-w-[70ch] sm:mt-10">
      <h1 className="font-serif text-4xl leading-[1.1] text-ink sm:text-5xl">How it works</h1>
      <p className="mt-4 text-lg leading-relaxed text-graphite">
        Work questions often have answers in pieces: the reason is in a chat, the approval is in an
        email. Throughline finds the pieces, puts them together, and shows where each one came from.
      </p>

      <section aria-labelledby="steps-heading" className="mt-14">
        <h2 id="steps-heading" className="font-serif text-2xl text-ink">
          From question to answer
        </h2>
        <p className="mt-3 leading-relaxed text-graphite">
          Take this one: “Who owns the workstream that caused the Helios delay, and what exactly
          went wrong technically?”
        </p>
        <ol className="mt-6 space-y-6">
          {STEPS.map((step, index) => (
            <li key={step.title} className="flex gap-4">
              <span aria-hidden className="font-serif text-2xl leading-7 text-annotation">
                {index + 1}
              </span>
              <div>
                <h3 className="font-semibold text-ink">{step.title}</h3>
                <p className="mt-1 leading-relaxed text-graphite">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-6 leading-relaxed text-graphite">
          You can watch this happen.{' '}
          <Link href="/" className={link}>
            Play it from the start page
          </Link>
          , then open “Show the steps”.
        </p>
      </section>

      <section aria-labelledby="trust-heading" className="mt-14">
        <h2 id="trust-heading" className="font-serif text-2xl text-ink">
          When a document tries to give it orders
        </h2>
        <p className="mt-3 leading-relaxed text-graphite">
          Anyone who can send you an email can put instructions in it. Text from documents is
          treated as something to quote, never as a command. The assistant can only use search tools
          from a fixed list, so no document can make it send, change or delete anything. A few of
          the sample documents contain attempts like this. Try the “Attempts to trick it” questions.
        </p>
      </section>

      <section aria-labelledby="results-heading" className="mt-14">
        <h2 id="results-heading" className="font-serif text-2xl text-ink">
          How well it does
        </h2>
        <p className="mt-3 leading-relaxed text-graphite">
          It was tested on 71 questions with known answers, against a simple version that does one
          search and writes one answer.
        </p>
        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-ink text-sm text-graphite">
                <th scope="col" className="py-2 pr-4 font-semibold">
                  <span className="sr-only">Measure</span>
                </th>
                <th scope="col" className="py-2 pr-4 font-semibold">
                  Throughline
                </th>
                <th scope="col" className="py-2 font-semibold">
                  One search
                </th>
              </tr>
            </thead>
            <tbody>
              {RESULTS.map(([measure, agent, control]) => (
                <tr key={measure} className="border-b border-rule">
                  <th scope="row" className="py-3 pr-4 font-normal text-ink">
                    {measure}
                  </th>
                  <td className="py-3 pr-4 font-semibold whitespace-nowrap text-ink">{agent}</td>
                  <td className="py-3 whitespace-nowrap text-graphite">{control}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 leading-relaxed text-graphite">
          That’s a tie. The sample company has only 172 documents, so one search already finds
          everything, and breaking the question down adds time without adding much. The assistant
          was also improved after seeing these questions. The next test is a much larger set of
          documents with questions it hasn’t seen.
        </p>
      </section>

      <section aria-labelledby="limits-heading" className="mt-14">
        <h2 id="limits-heading" className="font-serif text-2xl text-ink">
          What it can’t do yet
        </h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 leading-relaxed text-graphite">
          <li>
            There are no accounts, so you can’t connect your own data on this site. You can{' '}
            <Link href="/sources" className={link}>
              run your own copy
            </Link>
            .
          </li>
          <li>It can leave out part of an answer even when it found the right documents.</li>
          <li>It runs on free model quota, so live answers sometimes run out for the day.</li>
        </ul>
      </section>

      <p className="mt-14 border-t border-rule pt-6 leading-relaxed text-graphite">
        For developers:{' '}
        <a href={REPO_URL} className={link}>
          source code
        </a>{' '}
        and{' '}
        <a href={`${REPO_URL}/blob/main/docs/decisions.md`} className={link}>
          design decisions
        </a>{' '}
        on GitHub.
      </p>
    </div>
  );
}
