# throughline

Agentic RAG over scattered work data (mail / chat / notes): plans a multi-step retrieval,
gathers evidence across sources, answers with citations. Design rationale lives in
`docs/decisions.md`; read it before changing anything structural.

## Commands

| Task | Command |
|---|---|
| API dev server (:5000) | `pnpm start:dev` |
| UI dev server (:3000) | `cd ui && pnpm dev` (open `/?demo=1` to spend no quota) |
| Build / lint / test | `pnpm build` · `pnpm lint` · `pnpm test` |
| UI checks | `cd ui && pnpm lint && pnpm typecheck && pnpm test` |
| Conventions gate | `pnpm check:conventions` |
| Re-verify the corpus answer key | `pnpm corpus:generate --verify-only` (no model calls) |
| Eval suite | `pnpm eval` · `--baseline=single-shot` · `--subset=pr` · `--no-judge` · `--fresh` |
| Regression gate | `pnpm eval:compare` |
| Validate the judge | `pnpm eval:judge-agreement` (20 model calls) |
| Stale-claim scan | `pnpm scan:conflicts` (one model call per document; `--docs=` to narrow) |
| Re-record demo fixtures | `pnpm capture:runs` (server must be running) |
| Rebuild the Runs page data | `pnpm export:runs <db...>` (read-only; keeps only questions in `corpus/questions.yaml`) |
| Rebuild the index keyless | `EMBEDDING_PROVIDER=precomputed pnpm corpus:index` (**deletes `DATABASE_PATH` first**) |
| Is the vector artifact current? | `pnpm corpus:vectors --check` · regenerate with `--from-index` |

Node 22+, pnpm. Chat and embeddings default to Gemini, Groq is the fallback. Ollama is
supported in config but has never been exercised.

## Conventions

- **No module-level singletons.** Everything is `@Injectable()` and wired through Nest DI.
- **No `process.env` reads outside `src/config/`.** Add variables to `src/config/env.schema.ts`
  (Zod) and read them through `AppConfigService`.
- **No `console.log` in `src/`.** Use the Nest `Logger`.
- **Zod at every untrusted boundary**: HTTP bodies and query strings (`@Query('q') q: string`
  is a declaration, not a check) and every model reply (`parseJsonObject` requires a schema).
- **Domain unions are declared once** as a const tuple plus a type guard (`CORPUS_SOURCES` +
  `isCorpusSource`). `env.schema.ts` keeps its own copy so config stays free of domain imports.
- **Business logic never imports `better-sqlite3`.** Depend on `src/repositories/ports/`.
- **No abstraction before a second implementation exists.**
- **Comments explain why, in a line or two.** No history, no milestone tags.
- **Set `process.env` before importing anything that reaches `config.module.ts`.**
  `@nestjs/config` snapshots the environment at import time. Runners load the module graph
  with a deferred `require` after setting it, and verify the settings landed
  (`evals/harness/context.ts`).

`pnpm check:conventions` enforces the mechanical rules.

## Anti-goals (ask before reintroducing)

Postgres/pgvector repositories · per-vendor LLM classes or a router · hand-rolled
orchestration instead of LangGraph.js · client-specific ticketing integrations · a separate
guardrails repo · a public dataset instead of the synthetic corpus · a demo gated on uploaded
data.

## The corpus is an answer key

`corpus/ledger/*.yaml` is hand-authored ground truth, `corpus/generated/**` is model-written
prose expressing it, and `corpus/questions.yaml` derives questions from fact ids. Facts come
first; never write a question by reading a generated document. Editing any of these changes
what the evals measure. A hook runs `--verify-only` on such edits; if it reports a fact
missing, first ask whether the assigned document could express it at all (chronology,
author, audience). Use `/add-fact` to extend the ledger.

## The UI mirrors the API by hand

`ui/` deploys separately and cannot import from `src/`:

- `ui/lib/agent-events.ts` mirrors `src/agent/events.ts`. `cd ui && pnpm test` replays
  `fixtures/runs/*.json` through the reducer and fails on drift.
- `ui/lib/api.ts` mirrors `src/agent/examples/example-question.ts`, `GET /agent/sources` and
  `GET /agent/runs/:runId`.
  Nothing pins it, so keep `QuestionCategory` and `CorpusSource` open: an unknown value renders
  with its raw name.
- `ui/public/recordings/` holds copies of `fixtures/runs/`, played without the API.
  `pnpm capture:runs` writes both; `ui/lib/recordings.test.ts` then fails until the figures in
  `ui/lib/recordings.ts` match the new recordings.

Traps:
- `sessionId` comes from the server's `run_started`; the UI never mints one. Replays must not
  adopt the fixture's id.
- Citation markers are not evidence positions (synthesis sorts and truncates first). Build
  marker maps from the `citations` array only.
- `distance` is L2, lower is better, and not a 0–1 score.
- An empty `evidenceIds` is a legitimate miss; only `tool_finished.error` means failure.

## Agent and memory traps

- A session is one LangGraph thread and reducers merge or append, so every per-turn channel
  must be reset in `NEW_TURN_RESET`. Forgetting one gives a wrong answer on turn two.
- Checkpoint tables are created lazily by the saver, not `migrations.ts`; readers must
  tolerate their absence.
- Long-term memory lives in `memory_facts`, never in the chunk index, or it would be cited as
  a document. It has no per-visitor scope, so it is off on the public deployment.
- `MEMORY_DEDUP_DISTANCE` and `MEMORY_RECALL_DISTANCE` are specific to the embedding model;
  re-measure them if `EMBEDDING_MODEL` changes (`docs/memory-dedup-threshold.md`).
- Connector evidence ids are namespaced (`externalChunkId`) so they cannot collide with corpus
  chunk ids. A connector's `distance` is `null`.
- Only tools named in a server's `allowTools` are registered, and no tool argument is ever
  derived from document text.
- Node changes do not alter the eval `RunFingerprint`; measure them with `--fresh`.

## Eval traps

- The suite runs with connectors and long-term memory off.
- A failed run is never cached, and a judge failure degrades one question, not the suite.
- `citationValidity` rises as the agent cites less; read it beside `cited / answered`.
- `eval:compare` refuses to gate a run with more than 10% failures, on either side.
- The judge is separated by provider, not by tier. One call returns all three judged
  verdicts, so they are not independent. Bumping `JUDGE_RUBRIC` invalidates cached verdicts.

## Deployment

API: Docker on Render. UI: Vercel. Both deploy from `main`.

- The index is baked into the image from `corpus/index/embeddings.json`, so the build is
  keyless and a restart does not re-embed. Regenerate the vectors whenever the corpus or
  `CHUNK_SIZE` changes. `EMBEDDING_PROVIDER=precomputed` is build-time only.
- `POST /agent/ask` (5 / 10 min / IP, `?demo=1` exempt) and `GET /knowledge/search` (30 / 10
  min) are rate limited through separate named throttlers. The guard prefers
  `CF-Connecting-IP`, then the hop-counted `request.ip` (`TRUST_PROXY_HOPS`).
- `POST /knowledge/reindex` needs `Authorization: Bearer $ADMIN_TOKEN`; unset means 403.
- The quota fallback (replay a recording) arms only on `AllProvidersFailedError.quotaOnly`,
  never on a timeout or outage, and diverts the next request rather than the failing one.
- `?demo=1` replays a fixture with no model calls and writes no trace. `DEMO_MODE` is
  different: it runs the live pipeline and serves connectors from the bundled vault.
