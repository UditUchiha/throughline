import type { Metadata, Viewport } from 'next';
import { Newsreader, Public_Sans } from 'next/font/google';
import { AskProvider } from '@/components/AskProvider';
import { SiteHeader } from '@/components/SiteHeader';
import { REPO_URL } from '@/lib/site';
import './globals.css';

const newsreader = Newsreader({
  subsets: ['latin'],
  style: ['normal', 'italic'],
  variable: '--font-newsreader',
  display: 'swap',
});

// Designed for plain-language government documents: a working face that stays out
// of the way of the serif the reading happens in.
const publicSans = Public_Sans({
  subsets: ['latin'],
  variable: '--font-public-sans',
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
    { media: '(prefers-color-scheme: light)', color: '#f6f7f9' },
    { media: '(prefers-color-scheme: dark)', color: '#171c27' },
  ],
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${newsreader.variable} ${publicSans.variable}`}>
      <body className="min-h-dvh font-sans antialiased">
        <AskProvider>
          <div className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-5 sm:px-8">
            <SiteHeader />
            <main className="flex-1 pb-24">{children}</main>
            <footer className="flex flex-wrap justify-between gap-x-6 gap-y-2 border-t border-rule py-6 text-sm text-graphite">
              <span>Lumen Labs, its people and its documents are invented.</span>
              <a
                href={REPO_URL}
                className="font-semibold text-annotation underline-offset-4 hover:underline"
              >
                Source code on GitHub
              </a>
            </footer>
          </div>
        </AskProvider>
      </body>
    </html>
  );
}
