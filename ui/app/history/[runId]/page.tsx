import type { Metadata } from 'next';
import { PastRunView } from '@/components/PastRunView';

export const metadata: Metadata = {
  title: 'A past answer: throughline',
  robots: { index: false },
};

export default async function PastRunPage({ params }: { params: Promise<{ runId: string }> }) {
  return <PastRunView runId={(await params).runId} />;
}
