import type { EvalMode } from '../types';

/**
 * A full comparison is ~470 model calls against a free tier of ~20 per window,
 * so the flags exist to narrow the work or make it free (`--no-judge`).
 */
export interface EvalOptions {
  mode: EvalMode;
  /** Question ids to run. Empty means "everything the other filters allow". */
  only: string[];
  category: string | null;
  subset: 'full' | 'pr';
  limit: number | null;
  fresh: boolean;
  judge: boolean;
  /** `reset` clears long-term memory between questions so scores are order-independent. */
  memory: 'reset' | 'accumulate';
  /** Off by default: the demo vault is not in the answer key. */
  connectors: boolean;
  trace: boolean;
  concurrency: number;
  out: string;
  /** Defaults to a copy of the live database, so eval traces stay out of it. */
  database: string;
}

const FULL_RESULTS = './evals/results-latest.json';

const DEFAULTS: EvalOptions = {
  mode: 'agent',
  only: [],
  category: null,
  subset: 'full',
  limit: null,
  fresh: false,
  judge: true,
  memory: 'reset',
  connectors: false,
  trace: false,
  concurrency: 1,
  out: FULL_RESULTS,
  database: './database/evals.db',
};

/**
 * Only a full pass writes the canonical file: `writeResults` replaces a mode
 * wholesale, so a narrowed run would overwrite the full numbers.
 */
function defaultOutFor(options: EvalOptions): string {
  if (options.subset === 'pr') return './evals/results-pr-subset.json';
  const narrowed = options.category !== null || options.only.length > 0 || options.limit !== null;
  return narrowed ? './evals/results-partial.json' : FULL_RESULTS;
}

export const EVAL_USAGE = `
pnpm eval [flags]

  --baseline=single-shot   Run the non-agentic control instead of the agent
  --only=<id>[,<id>]       Run just these question ids
  --category=<name>        Run one category (single-hop, multi-hop, temporal,
                           distractor, chained, unanswerable, adversarial)
  --subset=pr              Run the committed CI subset (9 questions)
  --limit=<n>              Stop after n questions
  --fresh                  Ignore cached per-question results
  --no-judge               Deterministic metrics only; makes no model calls
  --memory=accumulate      Do not clear long-term memory between questions
  --connectors             Register MCP connectors (off by default — see README)
  --trace                  Send eval runs to LangSmith
  --concurrency=<n>        Questions in flight (default 1; raise at your quota's peril)
  --out=<path>             Results file. The default depends on the selection:
                           a full pass writes ./evals/results-latest.json, the PR
                           subset writes ./evals/results-pr-subset.json, and any
                           other narrowing writes ./evals/results-partial.json —
                           so a partial run never overwrites the full numbers.
  --database=<path>        Database to run against (default ./database/evals.db)
`.trim();

export function parseEvalArgs(argv: string[]): EvalOptions {
  // Fresh array: the spread is shallow and `--only` pushes into it.
  const options: EvalOptions = { ...DEFAULTS, only: [] };
  // Resolved after the loop: the default depends on flags that may come later.
  let explicitOut: string | null = null;

  for (const arg of argv) {
    const [flag, rawValue] = splitFlag(arg);

    switch (flag) {
      case '--baseline':
        if (rawValue !== 'single-shot') {
          throw new Error(
            `Unknown baseline "${rawValue ?? ''}". The only baseline is single-shot.`,
          );
        }
        options.mode = 'single-shot';
        break;
      case '--only':
        options.only.push(
          ...requireValue(flag, rawValue)
            .split(',')
            .map((id) => id.trim())
            .filter(Boolean),
        );
        break;
      case '--category':
        options.category = requireValue(flag, rawValue);
        break;
      case '--subset':
        if (rawValue !== 'pr' && rawValue !== 'full') {
          throw new Error(`--subset must be "pr" or "full", got "${rawValue ?? ''}"`);
        }
        options.subset = rawValue;
        break;
      case '--limit':
        options.limit = positiveInt(flag, rawValue);
        break;
      case '--fresh':
        options.fresh = true;
        break;
      case '--no-judge':
        options.judge = false;
        break;
      case '--memory':
        if (rawValue !== 'reset' && rawValue !== 'accumulate') {
          throw new Error(`--memory must be "reset" or "accumulate", got "${rawValue ?? ''}"`);
        }
        options.memory = rawValue;
        break;
      case '--connectors':
        options.connectors = true;
        break;
      case '--trace':
        options.trace = true;
        break;
      case '--concurrency':
        options.concurrency = positiveInt(flag, rawValue);
        break;
      case '--out':
        explicitOut = requireValue(flag, rawValue);
        break;
      case '--database':
        options.database = requireValue(flag, rawValue);
        break;
      default:
        throw new Error(`Unknown flag "${flag}".\n\n${EVAL_USAGE}`);
    }
  }

  options.out = explicitOut ?? defaultOutFor(options);
  return options;
}

function splitFlag(arg: string): [string, string | undefined] {
  const index = arg.indexOf('=');
  return index === -1 ? [arg, undefined] : [arg.slice(0, index), arg.slice(index + 1)];
}

function requireValue(flag: string, value: string | undefined): string {
  if (value === undefined || value === '') throw new Error(`${flag} needs a value, e.g. ${flag}=x`);
  return value;
}

function positiveInt(flag: string, value: string | undefined): number {
  const parsed = Number(requireValue(flag, value));
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${flag} must be a positive integer, got "${value ?? ''}"`);
  }
  return parsed;
}
