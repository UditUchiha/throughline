/**
 * Sweeps a scored cutoff over labelled observations. The number to read is
 * `separation`, not `best`: a cutoff inside a wide empty band is robust, one
 * where the classes overlap is a guess whatever its F1.
 */

export interface LabelledValue {
  value: number;
  positive: boolean;
  label?: string;
}

/** Required rather than defaulted: distances are lower-is-positive, scores the opposite. */
export type SweepDirection = 'lower-is-positive' | 'higher-is-positive';

export interface SweepPoint {
  threshold: number;
  truePositives: number;
  falsePositives: number;
  trueNegatives: number;
  falseNegatives: number;
  precision: number;
  recall: number;
  f1: number;
  accuracy: number;
}

export interface SweepResult {
  direction: SweepDirection;
  points: SweepPoint[];
  /**
   * Highest F1, ties broken towards fewer predicted positives. Ties are normal
   * (every cutoff inside a band scores the same), and fewer positives is the
   * conservative side: a wrong memory merge is irrecoverable.
   */
  best: SweepPoint | null;
  /** `null` when the classes overlap and no cutoff separates them. */
  separation: { low: number; high: number; width: number; midpoint: number } | null;
  counts: { positives: number; negatives: number };
}

function classify(value: number, threshold: number, direction: SweepDirection): boolean {
  return direction === 'lower-is-positive' ? value <= threshold : value >= threshold;
}

/**
 * Midpoints between adjacent values, plus one past each end. A cutoff exactly on
 * an observation would be decided by `<=` versus `<`, not by the data.
 */
function candidateThresholds(values: number[]): number[] {
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  if (sorted.length === 0) return [];

  const spread = sorted[sorted.length - 1] - sorted[0] || 1;
  const margin = spread * 0.05;
  const candidates = [sorted[0] - margin];

  for (let i = 1; i < sorted.length; i++) {
    candidates.push((sorted[i - 1] + sorted[i]) / 2);
  }
  candidates.push(sorted[sorted.length - 1] + margin);

  return candidates;
}

export function sweepThreshold(
  observations: LabelledValue[],
  direction: SweepDirection,
): SweepResult {
  const positives = observations.filter((o) => o.positive);
  const negatives = observations.filter((o) => !o.positive);

  const points: SweepPoint[] = candidateThresholds(observations.map((o) => o.value)).map(
    (threshold) => {
      let truePositives = 0;
      let falsePositives = 0;
      let trueNegatives = 0;
      let falseNegatives = 0;

      for (const observation of observations) {
        const predicted = classify(observation.value, threshold, direction);
        if (predicted && observation.positive) truePositives++;
        else if (predicted && !observation.positive) falsePositives++;
        else if (!predicted && observation.positive) falseNegatives++;
        else trueNegatives++;
      }

      const precision =
        truePositives + falsePositives === 0 ? 0 : truePositives / (truePositives + falsePositives);
      const recall =
        truePositives + falseNegatives === 0 ? 0 : truePositives / (truePositives + falseNegatives);

      return {
        threshold,
        truePositives,
        falsePositives,
        trueNegatives,
        falseNegatives,
        precision,
        recall,
        f1: precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall),
        accuracy:
          observations.length === 0 ? 0 : (truePositives + trueNegatives) / observations.length,
      };
    },
  );

  const predictedPositives = (point: SweepPoint): number =>
    point.truePositives + point.falsePositives;

  const best = points.reduce<SweepPoint | null>((winner, point) => {
    if (winner === null || point.f1 > winner.f1) return point;
    if (point.f1 < winner.f1) return winner;
    return predictedPositives(point) < predictedPositives(winner) ? point : winner;
  }, null);

  return {
    direction,
    points,
    best,
    separation: separationBand(positives, negatives, direction),
    counts: { positives: positives.length, negatives: negatives.length },
  };
}

/** The method of `docs/memory-dedup-threshold.md`: pick a cutoff where nothing falls. */
function separationBand(
  positives: LabelledValue[],
  negatives: LabelledValue[],
  direction: SweepDirection,
): SweepResult['separation'] {
  if (positives.length === 0 || negatives.length === 0) return null;

  const positiveEdge =
    direction === 'lower-is-positive'
      ? Math.max(...positives.map((o) => o.value))
      : Math.min(...positives.map((o) => o.value));
  const negativeEdge =
    direction === 'lower-is-positive'
      ? Math.min(...negatives.map((o) => o.value))
      : Math.max(...negatives.map((o) => o.value));

  const low = Math.min(positiveEdge, negativeEdge);
  const high = Math.max(positiveEdge, negativeEdge);

  const separated =
    direction === 'lower-is-positive' ? positiveEdge < negativeEdge : positiveEdge > negativeEdge;
  if (!separated) return null;

  return { low, high, width: high - low, midpoint: (low + high) / 2 };
}
