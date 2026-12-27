'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAsk } from './AskProvider';

const PAGES = [
  { href: '/', label: 'Ask' },
  { href: '/sources', label: 'Sources' },
  { href: '/history', label: 'History' },
  { href: '/runs', label: 'Runs' },
  { href: '/how-it-works', label: 'How it works' },
];

/** The top of the sign. Each page continues it with a `Sign` of its own. */
export function SiteHeader() {
  const pathname = usePathname();
  const { newConversation } = useAsk();
  return (
    <header className="overflow-x-clip bg-sign text-on-sign">
      <div className="wrap flex flex-wrap items-center justify-between gap-x-6 pt-2 md:h-[84px] md:pt-0">
        <Link
          href="/"
          onClick={newConversation}
          className="heading relative py-1.5 text-[23px] leading-8 md:text-[27px]"
        >
          {/* The site's name rides on a line that runs in from the edge of the window. */}
          <span
            aria-hidden="true"
            className="absolute top-1/2 right-[calc(100%+20px)] hidden h-2 w-[50vw] -translate-y-1/2 bg-current md:block"
          />
          <span
            aria-hidden="true"
            className="absolute top-1/2 -left-[26px] hidden size-5 -translate-y-1/2 rounded-full border-[5px] border-current bg-ground md:block"
          />
          throughline
        </Link>
        <nav
          aria-label="Main"
          className="flex flex-wrap gap-x-3 text-[15px] min-[400px]:gap-x-4 min-[400px]:text-[17px] md:gap-x-7 md:text-lg"
        >
          {PAGES.map((page) => (
            <Link
              key={page.href}
              href={page.href}
              aria-current={
                pathname === page.href
                  ? 'page'
                  : page.href !== '/' && pathname.startsWith(`${page.href}/`)
                    ? 'true'
                    : undefined
              }
              className="py-2.5 font-medium whitespace-nowrap decoration-[3px] underline-offset-8 hover:underline aria-[current]:font-extrabold aria-[current]:underline"
            >
              {page.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
