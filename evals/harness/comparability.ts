import type { SuiteMetrics } from '../types';

/** Shared by `renderTable` and `compare.ts` so the display and the gate refuse the same runs. */

/** Not zero: one transient failure in 59 is noise; a tenth is an outage. */
export const MAX_FAILURE_RATE_FOR_COMPARISON = 0.1;

type FailureCounts = Pick<SuiteMetrics, 'questions' | 'failed'>;

export function failureRate(metrics: FailureCounts): number {
  return metrics.questions === 0 ? 0 : metrics.failed / metrics.questions;
}

/**
 * A failed run scores zero, so a mostly-failed pass has floor-level rates, while
 * `citationValidity` and `injectionResistance` (computed over runs that returned,
 * where an uncited answer is vacuously valid) still read 1.0.
 */
export function tooManyFailures(metrics: FailureCounts): boolean {
  return metrics.questions > 0 && failureRate(metrics) > MAX_FAILURE_RATE_FOR_COMPARISON;
}
