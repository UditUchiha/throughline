import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RunsView } from '@/components/RunsView';
import { SignOpening } from '@/components/Sign';

export const metadata: Metadata = {
  title: 'Runs: throughline',
  description: 'Saved test runs, with the timing of every step, search and model call.',
};

export default function RunsPage() {
  return (
    <>
      <SignOpening
        title="Runs"
        about="Test questions the assistant was asked while it was being built, with the time every step, search and model call took. Open one to look inside, or compare two runs of the same question."
      />
      <div className="wrap pt-9">
        <Suspense>
          <RunsView />
        </Suspense>
      </div>
    </>
  );
}
