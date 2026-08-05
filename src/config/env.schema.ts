import { z } from 'zod';

// Exported for the eval harness, which needs it before Nest exists.
export const DEFAULT_DATABASE_PATH = './database/app.db';

const llmProviderEnum = z.enum(['gemini', 'groq', 'openrouter', 'ollama']).default('gemini');
// `precomputed` is build-time only: it replays committed vectors, so a server started
// with it fails on the first query embedding. See PrecomputedEmbeddingProvider.
const embeddingProviderEnum = z.enum(['gemini', 'ollama', 'precomputed']).default('gemini');
// Mirrors CorpusSource; restated so the env schema has no domain imports (it is parsed first).
const corpusSourceEnum = z.enum(['mail', 'chat', 'notes']);

// Not z.coerce.boolean(): JS truthiness would turn the string "false" into true.
const envBoolean = (fallback: 'true' | 'false' = 'false') =>
  z
    .string()
    .default(fallback)
    .transform((raw) => raw.trim().toLowerCase())
    .pipe(z.enum(['true', 'false', '1', '0']))
    .transform((value) => value === 'true' || value === '1');

/**
 * One entry of `MCP_SERVERS`: a child process speaking MCP over stdio. The value is a
 * command line the API executes, read once at boot and never from model output.
 */
const mcpServerSchema = z.object({
  // Becomes the tool-name prefix (`obsidian` -> `obsidian_search_notes`) and evidenceId namespace.
  name: z.string().regex(/^[a-z][a-z0-9_]*$/, 'MCP server name must be lower_snake_case'),
  command: z.string().min(1),
  args: z.array(z.string()).default([]),
  env: z.record(z.string(), z.string()).default({}),
  // Which corpus source the server's evidence is filed and styled under.
  source: corpusSourceEnum,
  // Required allowlist: a server may advertise writes and deletes, and discovery is not consent.
  allowTools: z.array(z.string().min(1)).min(1),
  // Parameter that receives the search query; inferred from the tool schema when unset.
  queryArg: z.string().min(1).optional(),
});

export type McpServerConfig = z.output<typeof mcpServerSchema>;

export const envSchema = z
  .object({
    PORT: z.coerce.number().int().positive().default(5000),

    // --- LLM provider (chat completions) ---
    LLM_PROVIDER: llmProviderEnum,
    LLM_API_KEY: z.string().optional(),

    // Comma-separated providers tried in order when the primary is out of quota or unreachable.
    LLM_FALLBACK_PROVIDERS: z
      .string()
      .default('')
      .transform((raw) =>
        raw
          .split(',')
          .map((name) => name.trim().toLowerCase())
          .filter(Boolean),
      )
      .pipe(z.array(llmProviderEnum.removeDefault())),

    // Per-provider keys; the active provider falls back to LLM_API_KEY. Each may hold several
    // comma-separated keys (free-tier quota is per credential); AppConfigService splits them.
    GEMINI_API_KEY: z.string().optional(),
    GROQ_API_KEY: z.string().optional(),
    OPENROUTER_API_KEY: z.string().optional(),
    LLM_MODEL_FAST: z.string().optional(),
    LLM_MODEL_DEFAULT: z.string().optional(),
    LLM_MODEL_DEEP: z.string().optional(),
    // Eval judge only, kept out of the answering chain so RunFingerprint is unaffected.
    // Must differ from the answering provider; ignored without an API key.
    EVAL_JUDGE_PROVIDER: llmProviderEnum.removeDefault().optional(),

    // Too low thins the judged set without failing; slow judges can queue past 90s.
    EVAL_JUDGE_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(90 * 1000),

    // Kept low: every retry counts against a free tier's quota, so retrying into a 429 makes it worse.
    LLM_MAX_RETRIES: z.coerce.number().int().nonnegative().default(2),
    // Only an error moves failover on. The SDK retries a timeout, so a hung provider costs
    // (LLM_MAX_RETRIES + 1) x this before failover; keep that well under AGENT_TIMEOUT_MS.
    LLM_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(10 * 1000),

    // --- Embedding provider ---
    EMBEDDING_PROVIDER: embeddingProviderEnum,
    EMBEDDING_API_KEY: z.string().optional(),
    // Must match EMBEDDING_PROVIDER's default; Ollama setups set both explicitly.
    EMBEDDING_MODEL: z.string().min(1).default('gemini-embedding-001'),
    EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().default(768),

    // Vectors replayed by EMBEDDING_PROVIDER=precomputed (`pnpm corpus:vectors`). The artifact's
    // own model id and dimensions win over the two variables above.
    EMBEDDING_VECTORS_PATH: z.string().min(1).default('./corpus/index/embeddings.json'),

    // --- Ollama (used when LLM_PROVIDER=ollama or EMBEDDING_PROVIDER=ollama) ---
    OLLAMA_URL: z.url().default('http://localhost:11434'),
    CHAT_MODEL: z.string().min(1).default('qwen3.5:9b'),

    // --- Paths ---
    DATABASE_PATH: z.string().min(1).default(DEFAULT_DATABASE_PATH),
    KNOWLEDGE_PATH: z.string().min(1).default('./corpus/generated'),
    // Recorded runs replayed for `?demo=1` and the quota fallback; written by `pnpm capture:runs`.
    DEMO_RUNS_PATH: z.string().min(1).default('./fixtures/runs'),
    // Source of the UI's example questions; only question text and category are served.
    CORPUS_QUESTIONS_PATH: z.string().min(1).default('./corpus/questions.yaml'),

    // --- Indexing ---
    REINDEX_INTERVAL_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(30 * 60 * 1000),

    // --- Retrieval ---
    TOP_K: z.coerce.number().int().positive().default(5),
    // Measured in words, not characters.
    CHUNK_SIZE: z.coerce.number().int().positive().default(700),
    CHUNK_OVERLAP: z.coerce.number().int().nonnegative().default(150),

    // Not enforced: nothing reads it. The value was measured for bge-m3@1024 and distance
    // thresholds do not transfer between embedding models; see docs/retrieval-threshold-study.md.
    RETRIEVAL_DISTANCE_THRESHOLD: z.coerce.number().nonnegative().default(0.9),

    // --- Agent ---
    MAX_HOPS: z.coerce.number().int().nonnegative().default(2),
    MAX_FAN_OUT: z.coerce.number().int().positive().default(5),

    // Wall-clock budget for one run; in-flight model calls are aborted when it expires.
    AGENT_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(60 * 1000),

    // --- Connectors ---

    // Serve connectors from bundled synthetic data. On by default so a fresh clone works
    // without connector credentials. Unlike `?demo=1`, it still runs the live pipeline.
    DEMO_MODE: envBoolean('true'),

    // JSON array of MCP servers, ignored while DEMO_MODE is on. Discovered once at boot:
    // a server that is down then is skipped for the life of the process.
    MCP_SERVERS: z
      .string()
      .default('[]')
      .transform((raw, ctx) => {
        try {
          return JSON.parse(raw) as unknown;
        } catch {
          ctx.addIssue({ code: 'custom', message: 'MCP_SERVERS must be valid JSON' });
          return z.NEVER;
        }
      })
      .pipe(z.array(mcpServerSchema)),

    // The synthetic vault DEMO_MODE's Obsidian connector serves.
    MCP_DEMO_VAULT_PATH: z.string().min(1).default('./fixtures/mcp/vault'),

    // Connect, list tools and each search call. Generous because an `npx`-launched server
    // may download its package on first connect.
    MCP_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(15 * 1000),

    // --- Memory ---

    // Cross-session memory. recall() has no per-visitor filter, so on a public deployment
    // without sign-in this must be false or one visitor's facts reach the next.
    LONG_TERM_MEMORY: envBoolean('true'),

    // Sessions the checkpointer keeps. A checkpoint is written every superstep with the full
    // state (~77KB per turn), so this must stay bounded.
    CHECKPOINT_RETENTION_SESSIONS: z.coerce.number().int().positive().default(50),

    // Minimum extraction importance (0..1); the first, free stage of the memory funnel.
    MEMORY_IMPORTANCE_FLOOR: z.coerce.number().min(0).max(1).default(0.5),

    // L2 distance at or below which a candidate merges into an existing fact. Specific to
    // the embedding model (docs/memory-dedup-threshold.md); re-measure if EMBEDDING_MODEL
    // changes. Too high merges distinct facts irrecoverably.
    MEMORY_DEDUP_DISTANCE: z.coerce.number().positive().default(0.35),

    // Facts injected per run; an irrelevant fact in the planner prompt misdirects retrieval.
    MEMORY_TOP_K: z.coerce.number().int().positive().default(3),

    // L2 ceiling for recalling a fact into a run. Without it every fact is recalled and
    // stamped used, so TTL decay never fires. Model-specific and thinly measured
    // (docs/memory-dedup-threshold.md); re-measure if EMBEDDING_MODEL changes.
    MEMORY_RECALL_DISTANCE: z.coerce.number().positive().default(0.49),

    // Days since a fact was last recalled into a run (not last updated) before it is forgotten.
    MEMORY_TTL_DAYS: z.coerce.number().int().positive().default(30),

    // Consolidation (merge near-duplicates, forget aged facts); one embedding call per fact.
    MEMORY_CONSOLIDATION_INTERVAL_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(6 * 60 * 60 * 1000),

    // --- Public surface ---

    // Rate limit on POST /agent/ask, the only control on an open endpoint. One question is
    // ~4 model calls, so 5 per 10 minutes is about one visitor's share of a free tier.
    // `?demo=1` is exempt.
    RATE_LIMIT_ENABLED: envBoolean('true'),
    RATE_LIMIT_WINDOW_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(10 * 60 * 1000),
    RATE_LIMIT_MAX_ASKS: z.coerce.number().int().positive().default(5),
    // GET /knowledge/search: same window, own bucket; one embedding call per search.
    RATE_LIMIT_MAX_SEARCHES: z.coerce.number().int().positive().default(30),

    // Bearer token for POST /knowledge/reindex. Blank disables the route (403) rather than opening it.
    ADMIN_TOKEN: z
      .string()
      .trim()
      .refine((token) => token === '' || token.length >= 16, {
        message: 'ADMIN_TOKEN must be at least 16 characters, or blank to disable reindex',
      })
      .optional()
      .transform((token) => token || undefined),

    // Express `trust proxy` hops. 0 behind a proxy puts every visitor in one rate-limit
    // bucket; too many lets a client forge X-Forwarded-For. Render's extra Cloudflare hop is
    // handled by AskThrottlerGuard preferring CF-Connecting-IP, not by raising this.
    TRUST_PROXY_HOPS: z.coerce.number().int().nonnegative().default(1),

    // How long replay fallback stays armed after all providers refuse on quota. A fixed
    // window because probing the quota would itself cost a model call.
    QUOTA_FALLBACK_COOLDOWN_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(10 * 60 * 1000),

    // --- Observability ---

    // Finished runs kept in the local trace store (~25-50KB each); always bounded.
    TRACE_RETENTION_RUNS: z.coerce.number().int().positive().default(200),

    // LangSmith's libraries read these from process.env; LangSmithTracing copies them there.
    LANGSMITH_TRACING: envBoolean(),
    LANGSMITH_API_KEY: z.string().optional(),
    LANGSMITH_PROJECT: z.string().min(1).default('throughline'),
    LANGSMITH_ENDPOINT: z.url().default('https://api.smith.langchain.com'),
  })
  .refine((env) => env.CHUNK_OVERLAP < env.CHUNK_SIZE, {
    message: 'CHUNK_OVERLAP must be smaller than CHUNK_SIZE',
  })
  // LangSmith drops traces without an error when unauthenticated, so fail at boot instead.
  .refine((env) => !env.LANGSMITH_TRACING || Boolean(env.LANGSMITH_API_KEY), {
    message: 'LANGSMITH_TRACING is enabled but LANGSMITH_API_KEY is not set',
    path: ['LANGSMITH_API_KEY'],
  });

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): EnvConfig {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    throw new Error(`Invalid environment configuration:\n${result.error.message}`);
  }
  return result.data;
}
