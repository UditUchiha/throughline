'use client';

import { useEffect, useRef } from 'react';
import { useAsk } from './AskProvider';

export function AskForm() {
  const { question, setQuestion, busy, stop, ask, followUp, view, demo, leaveDemo } = useAsk();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const ready = !busy && question.trim().length >= 3;

  const submit = () => {
    if (!ready) return;
    ask(question, false);
    setQuestion('');
  };

  // "/" jumps to the question box from anywhere that is not already a text field.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable="true"]')) return;
      event.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Grows with the question instead of scrolling inside a one-line box.
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight}px`;
  }, [question]);

  if (demo) {
    return (
      <p className="rounded-lg border border-rule bg-sheet px-4 py-3 text-graphite">
        This link shows recorded answers only.{' '}
        <button
          type="button"
          onClick={leaveDemo}
          className="font-semibold text-annotation underline-offset-4 hover:underline"
        >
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
      <label htmlFor="question" className="sr-only">
        Your question
      </label>
      <div className="flex items-end gap-3 rounded-lg border border-graphite bg-sheet py-2 pr-2 pl-4 focus-within:border-annotation focus-within:ring-1 focus-within:ring-annotation">
        <textarea
          id="question"
          ref={inputRef}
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
          placeholder={
            followUp
              ? 'Ask a follow-up question'
              : view.status === 'idle'
                ? 'Ask about Lumen Labs'
                : 'Ask another question'
          }
          className="min-h-10 flex-1 resize-none bg-transparent py-1.5 font-serif text-xl leading-snug text-ink placeholder:text-graphite focus:outline-none sm:text-2xl"
        />
        {busy ? (
          <button
            type="button"
            onClick={stop}
            className="h-10 shrink-0 rounded-md border border-ink px-4 text-sm font-semibold text-ink hover:bg-ink hover:text-paper"
          >
            Stop
          </button>
        ) : (
          <button
            type="submit"
            disabled={!ready}
            className="h-10 shrink-0 rounded-md bg-annotation px-5 text-sm font-semibold text-on-annotation disabled:opacity-40"
          >
            Ask
          </button>
        )}
      </div>

      <p className="mt-2 text-sm text-graphite">
        Live answers take about 20 seconds. You can ask 5 every 10 minutes.
      </p>
    </form>
  );
}
