import { createHash } from 'crypto';
import { readdirSync, readFileSync } from 'fs';
import { basename, extname, join, relative } from 'path';
import matter from 'gray-matter';
import { isCorpusSource, type CorpusSource } from '../common/types/knowledge.types';

export interface LoadedArticle {
  path: string;
  title: string;
  content: string;
  checksum: string;
  /** From frontmatter `source`, else inferred from the top-level directory. */
  source: CorpusSource | null;
  docId: string | null;
}

function extractTitle(content: string, fallback: string): string {
  const match = content.match(/^#\s+(.+)$/m);
  return match ? match[1].trim() : fallback;
}

/** "mail/thread-42.md" → "mail". */
function inferSourceFromPath(relPath: string): CorpusSource | null {
  const topDir = relPath.split(/[\\/]/)[0];
  return isCorpusSource(topDir) ? topDir : null;
}

function findMarkdownFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...findMarkdownFiles(full));
    else if (entry.isFile() && extname(entry.name) === '.md') found.push(full);
  }
  return found;
}

/** `path` stays relative to `knowledgePath` so it is unique across subfolders. */
export function loadMarkdownArticles(knowledgePath: string): LoadedArticle[] {
  return findMarkdownFiles(knowledgePath).map((fullPath) => {
    const relPath = relative(knowledgePath, fullPath);
    const raw = readFileSync(fullPath, 'utf-8');
    const checksum = createHash('sha256').update(raw).digest('hex');
    const { data: fm, content } = matter(raw);

    // An unknown frontmatter source falls back to the directory rather than being trusted.
    const source = isCorpusSource(fm.source) ? fm.source : inferSourceFromPath(relPath);
    const docId = typeof fm.docId === 'string' ? fm.docId : null;
    const title =
      typeof fm.title === 'string'
        ? fm.title
        : typeof fm.subject === 'string'
          ? fm.subject
          : extractTitle(content, basename(fullPath, '.md'));

    return { path: relPath, title, content, checksum, source, docId };
  });
}
