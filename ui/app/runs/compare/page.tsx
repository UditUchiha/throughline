import type { Metadata } from 'next';
import { CompareView } from '@/components/CompareView';

export const metadata: Metadata = {
  title: 'Two runs compared: throughline',
  robots: { index: false },
};

export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { a, b } = await searchParams;
  return <CompareView a={String(a)} b={String(b)} />;
}
