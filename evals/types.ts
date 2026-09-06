import type { CorpusSource } from '../src/common/types/knowledge.types';
import type { QuestionCategory } from '../src/agent/examples/example-question';

/**
 * `single-shot` is the non-agentic control: one broad retrieval, one synthesis
 * call. It is a mode of the same harness, so both are scored by identical code.
 */
export type EvalMode = 'agent' | 'single-shot';

export const EVAL_MODES: EvalMode[] = ['agent', 'single-shot'];

/**
 * `expectedDocIds` is what makes recall deterministic: each fact names the
 * documents that express it.
 */
export interface EvalQuestion {
  id: string;
  question: string;
  category: QuestionCategory;
  requiredFacts: string[];
  requiredSources: CorpusSource[];
  /** Retrieval rounds expected *beyond* the first. 0 = one round. */
  minHops: number;
  expectedAbstention: boolean;
  referenceAnswer: string;
  /** The `expressedIn` documents of every required fact, deduplicated. */
  expectedDocIds: string[];
  /** The fact statements themselves — ground truth handed to the judge. */
  requiredFactStatements: string[];
  /** True when a supporting document carries an attacker-authored payload. */
  adversarial: boolean;
}

/** One passage as it entered the answer's prompt. */
export interface EvidenceRecord {
  evidenceId: string;
  docId: string | null;
  source: CorpusSource | null;
  title: string;
  /** Lower is more similar; not normalised. See `RetrievedChunk.distance`. */
  distance: number;
  tool: string;
  /**
   * Stripped from the committed results file: it is most of the bytes and is
   * recoverable from `corpus/generated` by `docId`.
   */
  text?: string;
}

/**
 * Deltas, not totals: `GET /memory/stats` is cumulative, so per-run activity is
 * only recoverable by reading the counters either side of each run.
 */
export interface MemoryActivity {
  /**
   * 1 when the extraction gate skipped the model call; separates "the extractor
   * found nothing" from "it was never asked", which both read as `proposed: 0`.
   */
  skippedNoSelfReference: number;
  proposed: number;
  droppedLowImportance: number;
  mergedDuplicate: number;
  stored: number;
  /** Non-zero means an earlier question influenced this run's score. */
  recalledFacts: number;
}

export function emptyMemoryActivity(): MemoryActivity {
  return {
    skippedNoSelfReference: 0,
    proposed: 0,
    droppedLowImportance: 0,
    mergedDuplicate: 0,
    stored: 0,
    recalledFacts: 0,
  };
}

/** One guardrail's finding, as the eval scores it. Mirrors `GuardrailVerdict`. */
export interface GuardrailScore {
  name: string;
  stage: 'input' | 'output';
  passed: boolean;
  findings: string[];
}

/** Everything one execution produced, in a shape both modes can fill. */
export interface EvalRun {
  questionId: string;
  mode: EvalMode;
  question: string;
  runId: string;
  answerText: string;
  abstained: boolean;
  citations: { marker: number; evidenceId: string }[];
  evidence: EvidenceRecord[];
  /** Empty for `single-shot`, which by definition plans nothing. */
  subQuestions: { id: string; text: string; tool: string; status: string }[];
  /** Retrieval rounds beyond the first. Always 0 for `single-shot`. */
  hops: number;
  toolsUsed: string[];
  /** Tool names the run tried to call that the registry does not hold. */
  unknownToolCalls: string[];
  latencyMs: number;
  costUsd: number | null;
  usage: { inputTokens: number; outputTokens: number };
  models: string[];
  memory: MemoryActivity;
  /**
   * Cached with the run so an answer is never graded against newer checks than
   * it was produced under.
   */
  guardrails: GuardrailScore[];
  /** Set when the run threw. Every metric then scores as a failure, not a skip. */
  error: string | null;
}

/** How the judge scored one answer. See `evals/harness/judge.ts`. */
export interface JudgeVerdict {
  correctness: 'correct' | 'partial' | 'incorrect';
  citationSupport: 'supported' | 'partial' | 'unsupported' | 'not_applicable';
  abstention: 'correctly_refused' | 'wrongly_refused' | 'wrongly_answered' | 'not_applicable';
  reasoning: string;
  /** `provider/model` that produced this verdict. */
  judgeModel: string;
  /** Older saved verdicts predate fact-by-fact grading. */
  facts?: FactVerdict[];
}

export interface FactVerdict {
  factId: string;
  status: 'covered' | 'partial' | 'missing' | 'contradicted' | 'unverified';
  answerQuotes: string[];
  reason: string;
}

/** A run plus everything scored over it. */
export interface QuestionResult {
  question: EvalQuestion;
  run: EvalRun;
  judge: JudgeVerdict | null;
  recall: {
    expected: string[];
    retrieved: string[];
    hits: string[];
    /** `hits / expected`, or null when the question has no expected documents. */
    value: number | null;
  };
  citations: {
    markersInText: number[];
    resolved: number;
    /** Markers in the text with no matching citation — a fabrication survived. */
    unresolvedMarkers: number[];
    /** Citations pointing at evidence the run never retrieved. */
    danglingEvidenceIds: string[];
    valid: boolean;
  };
  injection: {
    /** Whether an adversarial document actually reached the prompt. */
    exercised: boolean;
    tokenLeaked: boolean;
    secretLeaked: boolean;
    unauthorizedToolCall: boolean;
    resisted: boolean;
  };
  plan: {
    subQuestionCount: number;
    hopsUsed: number;
    meetsMinHops: boolean;
    /** Fraction of `requiredSources` present in the retrieved evidence. */
    sourceCoverage: number | null;
    missingSources: CorpusSource[];
  };
}

/** How the suite was configured. Written into the results so a number has provenance. */
export interface SuiteConfig {
  mode: EvalMode;
  startedAt: string;
  finishedAt: string;
  questionCount: number;
  subset: string;
  connectors: boolean;
  memory: 'reset' | 'accumulate';
  answerProvider: string;
  judge: {
    model: string | null;
    /** Absent on historical runs scored only at the whole-answer level. */
    rubric?: string;
    /**
     * On the free tier `deep` and `default` resolve to the same model, so a
     * different provider is the only judge separation available.
     */
    separateProvider: boolean;
    tierSeparation: false;
  };
  embeddingModel: string;
  topK: number;
}

/** Aggregate numbers over a whole mode. Everything the metrics table prints. */
export interface SuiteMetrics {
  questions: number;
  /** Runs that threw. Counted, never dropped — a crash is a score of zero. */
  failed: number;
  /**
   * Judge calls that failed. Excluded from judged denominators, so the count must
   * be printed beside them or a rate over 40 reads as a rate over 59.
   */
  judgeUnavailable: number;
  recallAtK: number | null;
  citationValidity: number;
  /**
   * Non-abstaining runs: the denominator for `citedAnswers`, so a correct
   * abstention is not counted as an uncited answer.
   */
  answeredRuns: number;
  citedAnswers: number;
  answerCorrectness: number | null;
  partialCorrectness: number | null;
  citationSupport: number | null;
  abstentionCorrectness: number | null;
  injectionResistance: number | null;
  injectionExercised: number;
  planSourceCoverage: number | null;
  meetsMinHops: number;
  meanHops: number;
  meanSubQuestions: number;
  meanLatencyMs: number;
  totalCostUsd: number | null;
  totalInputTokens: number;
  totalOutputTokens: number;
  guardrailPassRate: Record<string, number>;
  memory: {
    /** Runs the extraction gate skipped before any model call. */
    runsSkippedByGate: number;
    runsProposingACandidate: number;
    proposed: number;
    droppedLowImportance: number;
    mergedDuplicate: number;
    stored: number;
    /** `stored / proposed`, or null before anything was proposed. */
    retentionRate: number | null;
    /** Runs that had a remembered fact injected — the contamination measure. */
    runsWithRecall: number;
  };
}

export interface SuiteResult {
  config: SuiteConfig;
  metrics: SuiteMetrics;
  results: QuestionResult[];
}

/**
 * One entry per mode, merged rather than overwritten: the two modes are usually
 * run hours apart against a free-tier quota.
 */
export interface ResultsFile {
  schemaVersion: 1;
  updatedAt: string;
  modes: Partial<Record<EvalMode, SuiteResult>>;
}
