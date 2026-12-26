import type { Metadata, Viewport } from 'next';
import { Sofia_Sans, Sofia_Sans_Semi_Condensed } from 'next/font/google';
import { AskProvider } from '@/components/AskProvider';
import { SiteHeader } from '@/components/SiteHeader';
import { REPO_URL } from '@/lib/site';
import './globals.css';

// Drawn for the city of Sofia's signs and timetables, which is the job it has here.
const sofia = Sofia_Sans({ subsets: ['latin'], variable: '--font-sofia', display: 'swap' });
const sofiaCondensed = Sofia_Sans_Semi_Condensed({
  subsets: ['latin'],
  variable: '--font-sofia-condensed',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'throughline: answers from mail, chat and notes, with sources',
  description:
    'Ask a question about a fictional company. Its email, chat and meeting notes are searched ' +
    'together, and every sentence in the answer points to the passage it came from.',
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffcb05' },
    { media: '(prefers-color-scheme: dark)', color: '#000000' },
  ],
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sofia.variable} ${sofiaCondensed.variable}`}>
      <body className="flex min-h-dvh flex-col font-sans text-[17px] leading-[26px] antialiased">
        <AskProvider>
          <SiteHeader />
          <main className="flex-1">{children}</main>
          <div className="wrap mt-14">
            <footer className="flex flex-wrap justify-between gap-x-6 gap-y-1 border-t-4 border-ink py-4 text-base text-soft">
              <span className="py-2.5">Lumen Labs, its people and its documents are invented.</span>
              <a href={REPO_URL} className="link py-2.5 font-bold text-ink">
                Source code on GitHub
              </a>
            </footer>
          </div>
        </AskProvider>
      </body>
    </html>
  );
}
