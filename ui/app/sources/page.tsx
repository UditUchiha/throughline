import type { Metadata } from 'next';
import { SourcesView } from '@/components/SourcesView';

export const metadata: Metadata = {
  title: 'Sources: throughline',
  description: 'What throughline searches, and how to connect your own notes.',
};

export default function SourcesPage() {
  return <SourcesView />;
}
