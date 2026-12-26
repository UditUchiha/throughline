# Design decisions

The choices that shape this codebase, why each was made, and what it costs.

## One OpenAI-compatible client instead of a class per vendor

Gemini, Groq, OpenRouter, OpenAI and Ollama all serve an OpenAI-compatible `/v1` API, so there is one
`OpenAICompatibleProvider` with a configurable `baseURL` and a per-provider model map. Calling
code asks for a logical tier (`fast`, `default`, `deep`) and never names a model.
`FailoverLlmService` walks a configured chain of providers when one refuses. The cost is that a
vendor with a different wire format, such as Anthropic's native API, needs its own client; none
is written until one is needed.

## LangGraph.js for orchestration

The agent is a LangGraph `StateGraph`: `recall → triage → plan → execute → reflect →
synthesize → remember`, where triage sends simple questions straight to `execute` and `reflect`
can loop back for another retrieval round up to `MAX_HOPS`. LangGraph supplies the checkpointer that persists a conversation, the
streamed graph events the UI renders, and tracing hooks; a hand-written loop would have to
rebuild all three. The price is a framework dependency and its reducer semantics: state
channels merge or append, so every per-turn channel has to be reset explicitly at the start of
a new turn in the same session.

## SQLite and sqlite-vec behind repository ports

All storage is one `better-sqlite3` file with `sqlite-vec` for nearest-neighbour search. The
corpus is under two hundred documents, so a separate database server would add a network hop
and an operational dependency without adding a capability. Business logic depends only on the
interfaces in `src/repositories/ports/`, bound through Nest DI, so a different store would be
an adapter rather than a rewrite. The conversation checkpointer shares the same connection
instead of opening a second writer.

## The embedding model is part of the index's identity

An index built with one embedding model is meaningless to another, and a dimension mismatch
does not always fail loudly. The first index build records the model in `index_meta`; every
boot compares it with the configured provider and refuses to start on a mismatch, with a
message saying what to delete. Changing embedding models therefore costs a full reindex, and
the distance thresholds measured in `docs/` have to be measured again.

## The corpus is an answer key written before the prose

The fictional company, Lumen Labs, starts as a hand-written ledger of entities and facts
(`corpus/ledger/`). A model writes the mail, chat and notes that express those facts, and
questions are derived from fact ids, never from reading a generated document. Because each
fact names the documents that express it, recall@k is a lookup rather than a judgment. The
generator checks that each fact's dates, amounts and names appear literally in its documents,
which is the failure that matters and needs no similarity threshold. The adversarial documents
are committed byte-for-byte, because an attack string a model rewrites on each run cannot be
scored.

## Evidence ids are minted at retrieval

Every passage gets a stable `evidenceId` the moment it enters agent state, and citations refer
to those ids, never to free text. That makes citation validity a deterministic check:
`resolveCitations` maps each `[n]` marker to a passage and `stripUnresolvedMarkers` removes any
that do not resolve. Sources outside the chunk index mint namespaced ids
(`externalChunkId`), because a connector's first result would otherwise mint `ev-1`, collide
with corpus chunk 1, and silently replace it during evidence merging.

## The question as asked is always searched

`plan` decomposes a complex question into sub-questions, and also issues the original question
verbatim as `sq0`, which counts against the fan-out budget. A sub-question rephrased to stand on
its own drifts away from the wording of the document holding the other half of the answer;
the verbatim search catches that document. The trade is one fewer decomposition slot per run.

That search goes deeper than the others, twelve results against five, and everything it finds
reaches the answer; the other searches fill what is left of the passage budget by rank. Passages
are not ranked across searches by distance, because distances to different queries are not
comparable: doing so dropped a document the question had found in favour of a follow-up's near
misses. The agent therefore starts from what the single-shot control has and adds to it.

## The answer is written in one pass

`synthesize` sends all passages in one call, with the plan as a checklist. An earlier version
extracted findings part by part and joined them, checking a verbatim quote for each. It lost more
than it caught: facts present in the passages were left out, and nothing worked out a number of
days or an order of events. If an answer cites nothing, the model is asked once more.

## The agent is measured against a single-shot control

`pnpm eval --baseline=single-shot` runs one retrieval and one synthesis call through the same
harness, retrieval service, citation code, guardrails and scoring as the agent. It searches
the question as deeply as the agent does (12 passages) and is scored the same way. The agent's
extra searches can add up to 8 more passages, and an answer that cites nothing gets a second try;
the control gets neither. The control can win, and when it does that result is reported as it
stands.

## The judge runs on a different provider

The judged metrics (answer correctness, citation support, abstention) need an LLM judge that is
not the model under test. On free tiers the `deep` tier resolves to the same model as
`default`, so separation comes from using a different vendor instead. When only one provider
is configured, the results record `separateProvider: false` and the report prints a warning.
One judge call returns all three verdicts for a question, which keeps the suite inside free
quotas at the price of the verdicts not being independent. `pnpm eval:judge-agreement` checks
the judge against twenty hand labels.

## Retrieved text is untrusted, and tools can only search

Once the system reads mail, documents are attacker-controlled. The defence is structural: a tool
takes `{query, topK, signal}`, only allowlisted tools are registered, and an unknown tool name
falls back to the default search. That holds even when the model fully obeys an injected
instruction, and `injection-resistance.spec.ts` checks it with every model stubbed to comply.
One channel stays open: `reflect` reads passages and writes the text of a follow-up search, so a
hostile document can influence a query. Over the local corpus that finds the wrong passage at
worst; a remote connector would receive that text, so connect only servers you trust with it.
Fencing retrieved text as untrusted in prompts is defence in depth on top of that. The
input guardrail refuses only oversized or padded questions; refusing on injection vocabulary
would also refuse honest questions about the attacks the corpus describes.

## Connectors join the same tool registry

An MCP server's tools are discovered at boot and adapted into the same `AgentTool` shape as the
corpus search tools, so the graph cannot tell them apart and no node changed to support them.
Discovery is not consent: only tools named in a server's `allowTools` are registered, which
matters when a server also advertises delete and write tools. Discovery runs once, so a server
that is down at boot stays unavailable until restart; a mutable registry would be machinery with
a single caller. The bundled demo connector is a real MCP server over an in-memory transport,
so the deployed demo exercises the actual connector path.

## The Docker build ships vectors, not a database

The index is built inside the image because free hosts have ephemeral disks and restart after
idling, and re-embedding the corpus on every wake would exhaust a free embedding quota before
the first visitor arrived. The build replays `corpus/index/embeddings.json`, vectors keyed by a
hash of each chunk's text, so it needs no API key and no network. The vectors are a sixth the
size of the equivalent sqlite file and are the only part of the index that cannot be recomputed
from git. Editing a document invalidates its key, so a stale artifact fails the build, and
`pnpm corpus:vectors --check` runs in CI.

## Long-term memory lives apart from the chunk index

Facts remembered across sessions are stored in `memory_facts` and `vec_memory_facts`, not in
the chunk index. The broad search tool applies no source filter, so a remembered fact stored
beside documents would be retrieved as evidence and cited as one. Memory reaches synthesis in
its own unnumbered block, so it can never become a citation. The public deployment runs with
`LONG_TERM_MEMORY=false`: recall has no per-visitor scope, and on a site without sign-in,
cross-session memory would also be cross-visitor.

## Recorded runs are the zero-quota demo

`?demo=1` replays a captured run from `fixtures/runs/` over the same route and event stream as
a live run, with no model calls, so UI work and visitors who arrive after quota runs out cost
nothing. The UI also ships copies of the recordings and plays those itself, because the API
sleeps when idle and a demo that waits a minute for it is not much of a demo. They keep their
original timestamps, so the step times shown are real. A live run that fails because every provider refused for quota diverts the next
request to a replay labelled as such. Timeouts and unreachable providers do not trigger it,
because answering an outage with a recording would present a broken system as a working one.

## Rate limits are per IP and budgeted in model calls

`POST /agent/ask` allows five questions per ten minutes per IP, since one question costs about
four model calls against a free tier of roughly twenty per window; replays are exempt.
`GET /knowledge/search` has its own, looser limit because each search embeds the query, and
reindexing requires an admin token and is refused when none is set. Behind a proxy the client
address has to be recovered correctly or every visitor shares one bucket, so the guard prefers
Cloudflare's `CF-Connecting-IP` and falls back to a configured number of trusted proxy hops.

## Stale-knowledge candidates are chosen by rank

`src/conflicts/` asks what the corpus is wrong about: which documents state something a later
one superseded. Candidate pairs come from each document's nearest neighbours by rank, not from a
distance cutoff, because embedding distances in this corpus are too compressed for a threshold
to separate related documents from unrelated ones. The scanner reads only the vector index,
never the ledger, so its findings are not graded against the answers it was given.

## Not built

- **PostgreSQL / pgvector adapters.** The SQLite ports already work; a second implementation
  adds no capability at this scale.
- **A provider class per vendor plus a router.** One OpenAI-compatible client covers every
  provider in use.
- **A hand-written orchestration loop.** It would rebuild the checkpointer, event streaming and
  tracing LangGraph already provides.
- **Client-specific ticketing integrations.** They carry client work with no general value.
- **A separate guardrails repository.** Guardrails are only meaningful measured against a real
  agent, so they live here and are scored by the same eval suite.
- **A public dataset in place of the synthetic corpus.** Public dumps have no answer key, and
  having a model label one means the eval is graded by the kind of model it tests.
- **A demo gated behind uploaded data.** One-click example questions from
  `corpus/questions.yaml` give a visitor something to ask at no cost.
- **A local in-process embedding model.** The keyless build is already solved by shipping
  vectors; switching models would invalidate the committed index and every measured threshold.
