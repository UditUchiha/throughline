import type { ChunkId } from '../rag/retrieved-chunk.type';
import type { Citation, Evidence } from './agent.types';
import { wrapUntrusted } from './untrusted-content';

/**
 * Derived from the chunk, not a per-run counter, so the same chunk retrieved by
 * two sub-questions dedupes. All tools share this id space: sources outside the
 * sqlite-vec index must namespace via `externalChunkId`, or a connector's `1`
 * collides with corpus chunk 1 and `mergeEvidence` drops one.
 */
export function mintEvidenceId(chunkId: ChunkId): string {
  return `ev-${chunkId}`;
}

/**
 * Renders evidence as the numbered, untrusted-fenced block the synthesis model
 * sees, plus the marker→evidenceId ordering. The model only ever sees `[n]`, so
 * citation validity is an integer range check.
 */
export function renderEvidenceBlock(evidence: Evidence[]): {
  text: string;
  ordering: string[];
} {
  const ordering = evidence.map((e) => e.evidenceId);
  const passages = evidence
    .map((e, i) => {
      const origin = [e.source, e.docId].filter(Boolean).join(' · ') || 'unknown source';
      return `[${i + 1}] (${origin}) ${e.title}\n${e.text}`;
    })
    .join('\n\n');

  return { text: wrapUntrusted(passages), ordering };
}

const MARKER_PATTERN = /\[(\d+)\]/g;

/** Models also write `[1, 2]`; as `[1][2]` each number is checked and rendered like any other. */
export function splitGroupedMarkers(answerText: string): string {
  return answerText.replace(/\[\d+(?:\s*,\s*\d+)+\]/g, (group) =>
    (group.match(/\d+/g) ?? []).map((marker) => `[${marker}]`).join(''),
  );
}

export interface CitationResolution {
  citations: Citation[];
  /** Markers the model emitted that point at nothing — a fabrication. */
  unresolved: number[];
}

/**
 * Maps every `[n]` back to an `evidenceId`. Out-of-range markers are reported,
 * not dropped: a fabricated citation is a scored failure.
 */
export function resolveCitations(answerText: string, ordering: string[]): CitationResolution {
  const citations: Citation[] = [];
  const unresolved: number[] = [];
  const seen = new Set<number>();

  for (const match of answerText.matchAll(MARKER_PATTERN)) {
    const marker = Number(match[1]);
    if (seen.has(marker)) continue;
    seen.add(marker);

    const evidenceId = ordering[marker - 1];
    if (evidenceId === undefined) {
      unresolved.push(marker);
      continue;
    }
    citations.push({ marker, evidenceId });
  }

  citations.sort((a, b) => a.marker - b.marker);
  return { citations, unresolved };
}

/** A dangling `[7]` would render as a citation the visitor cannot open. */
export function stripUnresolvedMarkers(answerText: string, unresolved: number[]): string {
  if (unresolved.length === 0) return answerText;
  const dangling = new Set(unresolved);
  return answerText.replace(MARKER_PATTERN, (marker, digits: string) =>
    dangling.has(Number(digits)) ? '' : marker,
  );
}
