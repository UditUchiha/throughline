import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { EvalMode, EvalRun, JudgeVerdict } from '../types';

/**
 * Per-question cache, so a run killed by quota resumes instead of restarting.
 * Runs and judgments are cached separately: re-judging must not re-run the agent,
 * and the judgment's key includes the answer so a new answer is always re-judged.
 */

const CACHE_ROOT = './evals/.cache';

/**
 * What changes a run's output. `--limit` and `--concurrency` are excluded: they
 * change which questions run, not what any one produces.
 */
export interface RunFingerprint {
  mode: EvalMode;
  answerProvider: string;
  embeddingModel: string;
  topK: number;
  maxHops: number;
  connectors: boolean;
  memory: 'reset' | 'accumulate';
  /** The registered tool menu, which is what the planner actually sees. */
  tools: string[];
  /**
   * Guardrail verdicts are cached with the run, so a changed set must invalidate
   * it. Names only: a guardrail whose logic changed needs `--fresh`.
   */
  guardrails: string[];
  /** Older caches counted `reflect` passes as hops; naming the meaning invalidates them. */
  hops: 'retrieval-rounds';
}

interface CachedRun {
  fingerprint: string;
  run: EvalRun;
}

interface CachedJudgment {
  fingerprint: string;
  /** Hash of the grading instructions, answer key, answer and cited evidence. */
  inputKey: string;
  judgeModel: string;
  verdict: JudgeVerdict;
}

function hash(value: unknown): string {
  return createHash('sha1').update(JSON.stringify(value)).digest('hex').slice(0, 16);
}

/** Question ids contain dots but never separators, so they are safe as filenames. */
function pathFor(kind: 'runs' | 'judgments', mode: EvalMode, questionId: string): string {
  return join(CACHE_ROOT, kind, mode, `${questionId}.json`);
}

function readJson<T>(path: string): T | null {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch {
    // A half-written file from an interrupted run is a miss, not a reason to abort the resume.
    return null;
  }
}

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

export class EvalCache {
  private readonly fingerprint: string;

  constructor(
    fingerprint: RunFingerprint,
    /** When true, every read misses. The run still writes, so `--fresh` refills. */
    private readonly disabled: boolean,
  ) {
    this.fingerprint = hash(fingerprint);
  }

  readRun(mode: EvalMode, questionId: string): EvalRun | null {
    if (this.disabled) return null;
    const cached = readJson<CachedRun>(pathFor('runs', mode, questionId));
    if (!cached || cached.fingerprint !== this.fingerprint) return null;
    // A cache file from an older build may still hold a failure.
    if (cached.run.error !== null) return null;
    return cached.run;
  }

  /**
   * Failed runs are never cached. A quota wall would otherwise be replayed as
   * finished work scoring zero; the cache exists so a killed run resumes, and must
   * not persist the thing that killed it.
   */
  writeRun(run: EvalRun): void {
    if (run.error !== null) return;
    const entry: CachedRun = { fingerprint: this.fingerprint, run };
    writeJson(pathFor('runs', run.mode, run.questionId), entry);
  }

  readJudgment(
    mode: EvalMode,
    questionId: string,
    inputKey: string,
    judgeModel: string,
  ): JudgeVerdict | null {
    if (this.disabled) return null;
    const cached = readJson<CachedJudgment>(pathFor('judgments', mode, questionId));
    if (!cached) return null;
    // A saved answer can be regraded when its key, evidence or rubric changes.
    if (cached.fingerprint !== this.fingerprint) return null;
    if (cached.inputKey !== inputKey) return null;
    if (cached.judgeModel !== judgeModel) return null;
    return cached.verdict;
  }

  writeJudgment(mode: EvalMode, questionId: string, inputKey: string, verdict: JudgeVerdict): void {
    const entry: CachedJudgment = {
      fingerprint: this.fingerprint,
      inputKey,
      judgeModel: verdict.judgeModel,
      verdict,
    };
    writeJson(pathFor('judgments', mode, questionId), entry);
  }
}
