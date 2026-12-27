import type { Metadata } from 'next';
import { TraceView } from '@/components/TraceView';

export const metadata: Metadata = {
  title: 'Inside a run: throughline',
  robots: { index: false },
};

export default async function RunPage({ params }: { params: Promise<{ runId: string }> }) {
  return <TraceView runId={(await params).runId} />;
}
