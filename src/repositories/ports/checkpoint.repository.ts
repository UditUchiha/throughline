/**
 * Retention for LangGraph checkpoints. Reads and writes belong to `SqliteSaver`;
 * it writes on every superstep and never forgets, so pruning lives here.
 */
export interface CheckpointRepository {
  /** Keeps the `limit` most recently written sessions; returns how many were dropped. */
  pruneToRecentSessions(limit: number): Promise<number>;
}
