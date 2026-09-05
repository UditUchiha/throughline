'use client';

import { useEffect, useId, useRef } from 'react';

export function AskForm({
  value,
  onChange,
  onSubmit,
  onStop,
  busy,
  replay,
  onReplayChange,
  followUp,
  asked,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  busy: boolean;
  replay: boolean;
  onReplayChange: (replay: boolean) => void;
  followUp: boolean;
  /** An answer is on screen, so this box asks the next question. */
  asked: boolean;
}) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const replayId = useId();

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
  }, [value]);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy && value.trim().length >= 3) onSubmit();
      }}
    >
      <label htmlFor="question" className="sr-only">
        Your question
      </label>
      <div className="flex items-end gap-3 border-b-2 border-ink pb-2 focus-within:border-annotation">
        <textarea
          id="question"
          ref={inputRef}
          rows={1}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            // Not mid-composition: Enter there confirms an IME candidate.
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              if (!busy && value.trim().length >= 3) onSubmit();
            }
          }}
          placeholder={
            followUp
              ? 'Ask a follow-up question'
              : asked
                ? 'Ask another question'
                : 'Ask about Lumen Labs'
          }
          className="min-h-10 flex-1 resize-none bg-transparent py-1.5 font-serif text-xl leading-snug text-ink placeholder:text-graphite focus:outline-none sm:text-2xl"
        />
        {busy ? (
          <button
            type="button"
            onClick={onStop}
            className="h-10 shrink-0 rounded-md border border-ink px-4 text-sm font-semibold text-ink hover:bg-ink hover:text-paper"
          >
            Stop
          </button>
        ) : (
          <button
            type="submit"
            disabled={value.trim().length < 3}
            className="h-10 shrink-0 rounded-md bg-annotation px-5 text-sm font-semibold text-on-annotation disabled:opacity-40"
          >
            Ask
          </button>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-graphite">
        <label htmlFor={replayId} className="inline-flex items-center gap-2">
          <input
            id={replayId}
            type="checkbox"
            checked={replay}
            onChange={(event) => onReplayChange(event.target.checked)}
            className="size-4 accent-annotation"
          />
          Replay recorded answers instead of asking the model
        </label>
        <span className="hidden sm:inline">
          Press <kbd className="rounded border border-rule px-1.5 font-sans text-xs">/</kbd> to type
        </span>
      </div>
    </form>
  );
}
