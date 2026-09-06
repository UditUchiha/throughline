import { createHash } from 'node:crypto';
import type { CorpusSource } from '../../common/types/knowledge.types';
import { externalChunkId, type RetrievedChunk } from '../../rag/retrieved-chunk.type';

/**
 * A calibration, not a measurement: `synthesize` ranks all evidence on L2
 * distance, which an MCP search cannot produce. Corpus chunks sit in 0.406–0.585
 * (`gemini-embedding-001`@768); a connector's best hit maps to 0.45 so it competes
 * with good corpus evidence without outranking it. Move it on eval evidence only.
 */
const CALIBRATED_BEST = 0.45;
const CALIBRATED_WORST = 0.62;

const SNIPPET_SEPARATOR = '\n…\n';

/** Roughly one corpus chunk. */
const MAX_PASSAGE_CHARS = 4000;

/** 0..1 relevance (higher is better) onto distance (lower is better). */
export function calibrateDistance(relevance: number): number {
  const clamped = Math.min(Math.max(relevance, 0), 1);
  return CALIBRATED_WORST - clamped * (CALIBRATED_WORST - CALIBRATED_BEST);
}

/**
 * A lone result lands mid-band: first out of one says nothing, and a server that
 * answers a miss with prose ("No results found.") must not outrank corpus evidence.
 */
export function relevanceFromRank(rank: number, total: number): number {
  if (total <= 1) return 0.5;
  return 1 - rank / (total - 1);
}

/** Field names to try, not a contract: `structuredContent` is server-defined. */
interface StructuredResult {
  id?: unknown;
  path?: unknown;
  uri?: unknown;
  /** Obsidian sends `filename`. */
  filename?: unknown;
  file?: unknown;
  title?: unknown;
  text?: unknown;
  content?: unknown;
  snippet?: unknown;
  matches?: unknown;
  score?: unknown;
}

interface Passage {
  ref?: string;
  title?: string;
  text: string;
  /** 0..1, higher is better. Undefined means "fall back to rank". */
  relevance?: number;
}

/**
 * Typed structurally because `Client.callTool` returns a union with the legacy
 * `toolResult` shape (no `content`), which the SDK type can't express without a cast.
 */
export interface McpToolResult {
  content?: unknown;
  structuredContent?: unknown;
  isError?: unknown;
  // Without the index signature this is a "weak type" and TypeScript rejects the
  // legacy `{ toolResult }` half of `callTool`'s return union.
  [key: string]: unknown;
}

export interface McpChunkOptions {
  /** The `evidenceId` namespace. */
  namespace: string;
  source: CorpusSource;
  topK: number;
}

/**
 * An error result throws: `execute` tells "found nothing" from "failed" only by
 * whether the call threw. Without a server-supplied id, identity is a hash of the
 * text, so `evidenceId` stays stable across runs.
 */
export function toRetrievedChunks(
  result: McpToolResult,
  options: McpChunkOptions,
): RetrievedChunk[] {
  if (result.isError === true) {
    throw new Error(errorMessage(result));
  }

  const passages = readStructured(result) ?? readTextBlocks(result);
  const kept = passages.slice(0, options.topK);

  return kept.map((passage, rank) => {
    const ref = passage.ref ?? contentRef(passage.text);
    const relevance = passage.relevance ?? relevanceFromRank(rank, kept.length);

    return {
      chunkId: externalChunkId(options.namespace, ref),
      articleId: null,
      articleTitle: passage.title ?? ref,
      text: truncate(passage.text),
      distance: calibrateDistance(relevance),
      source: options.source,
      docId: `${options.namespace}:${ref}`,
    };
  });
}

function errorMessage(result: McpToolResult): string {
  const text = readTextBlocks(result)
    .map((passage) => passage.text)
    .join(' ')
    .trim();
  return text || 'MCP tool reported an error with no message';
}

/**
 * `undefined` (no list, or one we cannot read) falls through to the text blocks.
 * An empty list is `[]`: falling through would turn the server's "No matching
 * notes." prose into a passage.
 */
function readStructured(result: McpToolResult): Passage[] | undefined {
  const structured = result.structuredContent ?? jsonInTextBlocks(result);
  const list = Array.isArray(structured)
    ? structured
    : isRecord(structured) && Array.isArray(structured.results)
      ? structured.results
      : undefined;

  if (!list) return undefined;
  if (list.length === 0) return [];

  const passages = list.filter(isRecord).map(toPassage).filter(isPassage);
  return passages.length > 0 ? passages : undefined;
}

function toPassage(entry: StructuredResult): Passage | null {
  const text = firstString(entry.text, entry.content, entry.snippet) ?? joinMatches(entry.matches);
  if (!text) return null;

  return {
    ref: firstString(entry.path, entry.uri, entry.id, entry.filename, entry.file),
    title: firstString(entry.title, entry.path, entry.uri, entry.filename, entry.file),
    text,
    relevance: usableRelevance(entry.score),
  };
}

/** For servers like Obsidian that report where they matched (`matches: [{ context }]`) instead of a passage. */
function joinMatches(matches: unknown): string | undefined {
  if (!Array.isArray(matches)) return undefined;

  const contexts = matches
    .filter(isRecord)
    .map((match) => firstString(match.context, match.text, match.excerpt, match.snippet))
    .filter((context): context is string => context !== undefined);

  return contexts.length > 0 ? contexts.join(SNIPPET_SEPARATOR) : undefined;
}

/**
 * Off-scale scores are ignored, not clamped: Obsidian's small negatives would all
 * clamp to 0 and erase the order. Rank is the better guess when the scale is unknown.
 */
function usableRelevance(score: unknown): number | undefined {
  if (typeof score !== 'number' || !Number.isFinite(score)) return undefined;
  return score >= 0 && score <= 1 ? score : undefined;
}

/**
 * Most servers serialise their structure into one text block (`structuredContent`
 * is a late protocol addition); read as text it would be one giant passage.
 */
function jsonInTextBlocks(result: McpToolResult): unknown {
  for (const passage of readTextBlocks(result)) {
    const trimmed = passage.text.trim();
    if (!trimmed.startsWith('[') && !trimmed.startsWith('{')) continue;

    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed;
      if (isRecord(parsed) && Array.isArray(parsed.results)) return parsed;
    } catch {
      // Not JSON; read it as text.
    }
  }
  return undefined;
}

/** Non-text blocks are dropped: a placeholder for an image is a passage that can only mislead. */
function readTextBlocks(result: McpToolResult): Passage[] {
  const blocks = Array.isArray(result.content) ? result.content : [];

  return blocks.flatMap((block: unknown) => {
    if (!isRecord(block) || block.type !== 'text') return [];
    const text = block.text;
    return typeof text === 'string' && text.trim().length > 0 ? [{ text }] : [];
  });
}

function contentRef(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 12);
}

function truncate(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= MAX_PASSAGE_CHARS) return trimmed;
  return `${trimmed.slice(0, MAX_PASSAGE_CHARS)}\n… (truncated)`;
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPassage(value: Passage | null): value is Passage {
  return value !== null;
}
