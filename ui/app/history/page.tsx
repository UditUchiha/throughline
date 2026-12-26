import type { Metadata } from 'next';
import { HistoryView } from '@/components/HistoryView';

export const metadata: Metadata = {
  title: 'History: throughline',
  description: 'The questions you asked from this browser, with how each answer was made.',
};

export default function HistoryPage() {
  return <HistoryView />;
}
