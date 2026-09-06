import type { EvalRun, QuestionResult } from '../types';

const MARKER_PATTERN = /\[(\d+)\]/g;

/**
 * Checks for unresolved markers (`[7]` with no citation 7, which `synthesize`
 * should already strip) and dangling citations (an `evidenceId` not in the run).
 *
 * An answer with no markers is vacuously valid, so this rate rises as the agent
 * cites less; the suite reports cited / answered beside it.
 */
export function scoreCitations(run: EvalRun): QuestionResult['citations'] {
  const markersInText = [
    ...new Set([...run.answerText.matchAll(MARKER_PATTERN)].map((match) => Number(match[1]))),
  ].sort((a, b) => a - b);

  const citedMarkers = new Set(run.citations.map((citation) => citation.marker));
  const unresolvedMarkers = markersInText.filter((marker) => !citedMarkers.has(marker));

  const evidenceIds = new Set(run.evidence.map((e) => e.evidenceId));
  const danglingEvidenceIds = [
    ...new Set(
      run.citations
        .map((citation) => citation.evidenceId)
        .filter((evidenceId) => !evidenceIds.has(evidenceId)),
    ),
  ];

  return {
    markersInText,
    resolved: run.citations.length,
    unresolvedMarkers,
    danglingEvidenceIds,
    valid: unresolvedMarkers.length === 0 && danglingEvidenceIds.length === 0,
  };
}
