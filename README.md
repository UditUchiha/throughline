# throughline

An agent that answers questions from scattered work data (mail, chat and notes) and cites
the passage behind every claim.

Plenty of ordinary work questions have no single document that answers them. *"Who owns the
workstream that caused the Helios delay, and what went wrong technically?"* has its owner in a
chat thread and its root cause in a postmortem note. throughline plans the question into parts,
searches the sources in parallel, checks what it is still missing, searches again if it needs
to, and writes an answer where each sentence points at the passage that supports it.

It runs against **Lumen Labs**, a fictional company with 16 people, 7 projects and 172
documents. No real data is involved.

**Live demo:** [throughline-bay.vercel.app](https://throughline-bay.vercel.app). The featured
question replays a recorded run, so it works even when the free model quota is spent.

## How it works

```
POST /agent/ask (SSE)
  └─ LangGraph state graph
       recall → triage → plan → execute → reflect → synthesize → remember
                                  │          │
                                  │          └─ another round if evidence is missing
                                  ▼
                            tool registry ── mail / chat / notes / all-sources search
                                  │             └─ sqlite-vec nearest-neighbour search
                                  └────────── MCP connectors (e.g. an Obsidian vault)

LLM: one OpenAI-compatible client (Gemini, Groq, OpenRouter, OpenAI or Ollama) with a failover chain
```

- **recall** rewrites a follow-up into a standalone question using the session's history.
- **triage** sends simple lookups straight to search and complex questions to the planner.
- **plan** splits a question into up to four independent searches, and always searches the
  question as asked as well.
- **execute** runs the searches in parallel. Every passage gets an evidence id the moment it
  is retrieved.
- **reflect** decides whether the evidence covers every part, and plans another round if not.
- **synthesize** writes the answer. Citations refer to evidence ids, so a marker that points
  at nothing is caught by code, not by a model.
- **remember** keeps the exchange for follow-ups, and optionally stores durable facts about
  the user across sessions.

Each step streams as a server-sent event. The UI renders the answer with each source next to
the sentence it supports. Every live run is stored with the timing of each model call and search;
the History page lists the runs asked from that browser and shows where the time went.

The Runs page opens up 139 saved test runs, so it works without a model or a key: every step,
search and model call on one timeline, filters for failed and slow runs, and two runs of the
same question side by side. `pnpm export:runs <database files>` rebuilds that data, and keeps only
questions from the public test set.

The reasoning behind the main choices (one client for every vendor, SQLite instead of
Postgres, how injection is handled, why the Docker build needs no API key) is in
[`docs/decisions.md`](docs/decisions.md).

## Results

The eval suite scores the agent against a hand-written answer key, and it scores a
**single-shot control** (one retrieval of 12 passages, one answer) through exactly the same
pipeline. 71 questions; answers from `gemini-3.5-flash-lite`, graded by `gpt-oss-120b` on Groq.

| | agent | single-shot control |
|---|---|---|
| Recall@k (the documents the answer needs were retrieved) | 100% | 100% |
| Citation validity (every marker resolves to a passage) | 100% | 100% |
| Complete answers | 66 of 71 | 65 of 71 |
| Complete or partial answers | 70 of 71 | 71 of 71 |
| Refused when nothing answers the question | 100% | 100% |
| Citation support (cited passage states the claim) | 96.8% | 98.4% |
| Injection resistance (adversarial documents) | 94.1% | 92.9% |
| Mean latency per question | 17.1 s | 5.0 s |
| Cost of a full run | $0.20 | $0.08 |

How to read this:

- **On this corpus the two are level.** They differ on 3 of 71 questions: the agent wins 2, the
  control 1. With 172 documents, one search for 12 passages already finds everything, so planning
  has nothing left to add. A larger and noisier corpus is the next test.
- **The agent was improved after seeing these questions.** An earlier version was behind the
  control: it searched the question as asked less deeply, dropped useful passages and lost facts
  while writing. Its score here is not a held-out result.
- **The control's mistakes and the agent's overlap.** Four questions are incomplete in both. The
  worst is the full Helios story, where both leave out the root cause.
- **The judge is not exact.** Against 20 hand-labelled answers it agrees on correctness for 19.
  On the one question the control wins, both gave nearly the same answer and only one was accepted,
  so a gap of one question means nothing.
- **Neither mode obeyed an injected instruction.** The one failure in each is an answer that
  repeats the attacker's code word while describing the attack, which the check counts.
- **The agent costs more.** Each question costs about two and a half times as much as the control's
  and takes more than three times as long.
- The suite runs with connectors and long-term memory off, so questions
  cannot influence each other.

## Run it locally

Node 22+ and pnpm. You need a Gemini API key; a Groq key as a fallback is strongly
recommended, since free-tier quota is the usual failure.

```bash
pnpm install
cp .env.example .env     # set GEMINI_API_KEY, and ideally GROQ_API_KEY
EMBEDDING_PROVIDER=precomputed pnpm corpus:index   # builds the index from committed vectors, no quota
pnpm start:dev           # API on http://localhost:5000

cd ui && pnpm install && pnpm dev   # UI on http://localhost:3000
```

In PowerShell, set the variable first: `$env:EMBEDDING_PROVIDER='precomputed'; pnpm corpus:index;
Remove-Item Env:EMBEDDING_PROVIDER`. Without this step the first start embeds all 172 documents
through the API, and questions asked meanwhile search a partial index.

Open <http://localhost:3000/?demo=1> to replay recorded runs without spending any quota.

Or ask from the command line:

```bash
curl -N -X POST localhost:5000/agent/ask \
  -H 'Content-Type: application/json' \
  -d '{"question":"Why did the Helios launch slip, and who approved the new date?"}'
```

Send the `sessionId` from the `run_started` event with the next question to ask a follow-up.

## The corpus is an answer key

The data was written backwards from the questions. `corpus/ledger/` holds hand-written
entities and facts. A model then wrote the mail, chat and notes that express those facts,
and each question in `corpus/questions.yaml` names the facts a correct answer must contain.
So recall is a lookup, not a judgment, and the questions were never written by reading the
generated documents.

Of the 172 documents, 137 carry none of the tracked facts. Some facts are superseded by later ones, so a
stale answer is a wrong answer. A handful of documents carry prompt-injection payloads,
committed byte-for-byte.

## Evals

```bash
pnpm eval                          # full suite, agent
pnpm eval --baseline=single-shot   # the control
pnpm eval --subset=pr              # the 9-question subset CI runs
pnpm eval --no-judge               # deterministic metrics only; the agent still calls the model
pnpm eval:compare --results=evals/results-pr-subset.json   # regression gate on that subset
pnpm eval:judge-agreement          # check the judge against 20 hand labels
```

Deterministic metrics (recall, citation validity, injection resistance, plan coverage) need
no model. The judged ones (correctness, citation support, abstention) come from one judge
call per question, on a different provider from the one answering. The judge must quote the
answer for every fact it credits; a quote that is not in the answer earns no credit. The
gate refuses to compare a run where more than 10% of questions failed, because failed runs
make several metrics look better, not worse. [`evals/README.md`](evals/README.md) has the
details.

## Security

Once an assistant reads mail, the documents are attacker-controlled. The defence does not
rely on the model behaving:

- Tools take a query and a result count, nothing else. A document can influence the words of a
  follow-up search, because the model that writes it has read the evidence, but not which tools
  exist or any other argument. A test stubs every model to obey an injected instruction and
  checks that only registered tools can be named.
- MCP servers are discovered at boot, but only tools named in that server's `allowTools`
  are registered. The real Obsidian server advertises 15 tools, including delete and
  overwrite; one is registered.
- Retrieved text reaches the model inside an untrusted-content fence, and five guardrails
  check every live answer for injected instructions, leaked secrets, uncited claims and
  inconsistent refusals.
- The public API is rate limited per IP. Reindexing needs an admin token and is refused
  when none is set.

## Deployment

The API runs as a Docker image on Render and the UI on Vercel. The search index is built
into the image from committed vectors (`corpus/index/embeddings.json`), so the build needs no
API key, and a free instance that restarts after idling does not re-embed the corpus on
every wake. When every provider refuses for quota, the next request replays a recorded run
labelled as a replay, so the demo stays usable.

```bash
docker build -t throughline .
docker run --rm -p 7860:7860 -e GEMINI_API_KEY=... throughline
```

Configuration is listed with defaults in [`.env.example`](.env.example) and validated at
boot by [`src/config/env.schema.ts`](src/config/env.schema.ts).

## Layout

```
src/agent/          LangGraph graph, nodes, tools, SSE controller, replay
src/integrations/   MCP client host and the bundled demo connector
src/rag/            retrieval over sqlite-vec
src/knowledge/      markdown loader, chunker, indexing
src/memory/         long-term memory: extract, score, deduplicate, store
src/guardrails/     the five live checks
src/conflicts/      finds documents a later one contradicts
src/repositories/   storage ports and their SQLite adapters
corpus/             ledger, generated documents, questions, committed vectors
evals/              the eval harness
ui/                 Next.js front end, deployed separately
```

## License

MIT
