'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAsk } from './AskProvider';

const PAGES = [
  { href: '/', label: 'Ask' },
  { href: '/sources', label: 'Sources' },
  { href: '/how-it-works', label: 'How it works' },
];

export function SiteHeader() {
  const pathname = usePathname();
  const { newConversation } = useAsk();
  return (
    <header className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 py-6">
      <Link
        href="/"
        onClick={newConversation}
        className="font-serif text-2xl font-semibold tracking-tight text-ink"
      >
        throughline
      </Link>
      <nav aria-label="Main" className="flex gap-5 text-sm font-semibold sm:gap-7">
        {PAGES.map((page) => (
          <Link
            key={page.href}
            href={page.href}
            aria-current={pathname === page.href ? 'page' : undefined}
            className="border-b-2 border-transparent py-1 text-graphite hover:text-ink aria-[current=page]:border-annotation aria-[current=page]:text-ink"
          >
            {page.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
