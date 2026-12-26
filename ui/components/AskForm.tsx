'use client';

import { useEffect, useRef } from 'react';
import { useAsk } from './AskProvider';

/** A field with its button, in the colour of whatever it sits on. */
export const FIELD_BOX =
  'flex border-4 border-current focus-within:outline-3 focus-within:outline-offset-3 focus-within:outline-current';
export const FIELD =
  'min-h-[52px] min-w-0 flex-1 bg-ground px-4 text-[17px] text-ink focus-visible:outline-none md:text-[19px]';
export const FIELD_BUTTON = 'flex-none bg-current px-5 text-[19px] font-bold md:px-8';

export function AskForm({ label }: { label: string }) {
  const { question, setQuestion, busy, ask, demo, leaveDemo } = useAsk();
  const input = useRef<HTMLTextAreaElement>(null);

  const submit = () => {
    if (busy || question.trim().length < 3) {
      input.current?.focus();
      return;
    }
    ask(question);
    setQuestion('');
    window.scrollTo({ top: 0 });
  };

  // "/" jumps to the question box from anywhere that is not already a text field.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable="true"]')) return;
      event.preventDefault();
      input.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Grows with the question instead of scrolling inside a one-line box.
  useEffect(() => {
    if (!input.current) return;
    input.current.style.height = 'auto';
    input.current.style.height = `${input.current.scrollHeight}px`;
  }, [question]);

  if (demo) {
    return (
      <p>
        This link shows recorded answers only.{' '}
        <button type="button" onClick={leaveDemo} className="link min-h-11 font-bold">
          Ask your own question
        </button>
      </p>
    );
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <label htmlFor="question" className="mb-2 block text-lg leading-6 font-bold">
        {label}
      </label>
      <div className={FIELD_BOX}>
        <textarea
          id="question"
          ref={input}
          rows={1}
          // The API refuses anything longer.
          maxLength={600}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            // Not mid-composition: Enter there confirms an IME candidate.
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit();
            }
          }}
          className={`${FIELD} resize-none py-[13px] leading-[26px]`}
        />
        <button type="submit" className={FIELD_BUTTON}>
          <span className="text-on-ink">Ask</span>
        </button>
      </div>
      <p className="mt-2 text-base leading-[23px]">
        Takes about 20 seconds. You can ask 5 every 10 minutes.
      </p>
    </form>
  );
}
