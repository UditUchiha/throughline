# evals

The eval harness, the guardrail scores and the CI gate. It answers one question: does the agent
beat single-shot RAG on this corpus? Current numbers are in the root README. The corpus is an
answer key: `corpus/ledger/*.yaml` is hand-authored ground truth and every question in
`corpus/questions.yaml` names the facts it needs, so most metrics are set-membership tests
rather than LLM judgments.

```bash
pnpm eval                          # the agent, every question
pnpm eval --baseline=single-shot   # the single-shot control, same questions
pnpm eval --subset=pr              # the nine-question CI subset
pnpm eval --no-judge               # deterministic metrics only, zero model calls
pnpm eval --help                   # every flag

pnpm eval:compare                  # results vs evals/baseline.json; exits 1 on a regression
pnpm eval:sweep                    # re-derive RETRIEVAL_DISTANCE_THRESHOLD from a finished run
pnpm eval:judge-agreement          # the judge vs 20 hand labels
```

## Agent vs control

The control (`harness/run-baseline.ts`) does one retrieval of 12 passages, as deep as
the agent's own search for the question as asked, and one synthesis call. The agent may read up to
20: whatever its other searches add on top of those 12. There is no triage, planning, reflection or
memory. It shares retrieval, citation and guardrail code with the agent, and its prompt is kept
close to the agent's synthesis prompt. One more difference favours the agent on the citation
metrics: if its answer cites nothing, it is asked once more, and the control is not.

The table compares the two modes when both are in the results file, and prints no delta when
they ran different questions or judge rubrics, or either had more than 10% of runs fail.

## Model calls

A full comparison is roughly 500 calls: about 4 per agent question, 1 per control question, and 1 or 2 judge calls per question
in each mode. On a free tier of around 20 requests per window that
takes hours and will be interrupted, so runs and judgments are cached per question under
`evals/.cache/` (git-ignored) and a killed pass resumes. A failed run is never cached, so a quota
error is retried next pass instead of replayed as a zero. A judge failure leaves one question
unjudged and the suite continues.

Only a full pass writes `results-latest.json`, replacing that mode's entry and keeping the
other's. `--subset=pr` writes `results-pr-subset.json`, any other narrowing (`--only`,
`--category`, `--limit`) writes the git-ignored `results-partial.json`, and `--out` overrides.

The run cache is keyed by a fingerprint of mode, provider chain, embedding model, `TOP_K`,
`MAX_HOPS`, connectors, memory mode, the registered tool names and the guardrail names. Changes
to graph nodes, prompts or guardrail logic do not alter the fingerprint, so measuring one needs
`--fresh`. A judgment is keyed separately on the rubric, the judge prompt, the answer key, the
answer and the cited passages, so a new answer is always re-judged.

## Environment

The suite boots the real Nest application against a copy of the live database
(`./database/evals.db` by default) and reindexes first, so a stale index is reported rather than
measured. Two settings are fixed for every run and recorded in the results file:

- **Connectors off.** `DEMO_MODE` defaults to on and its vault is not in the answer key, so the
  harness sets `DEMO_MODE=false` and `MCP_SERVERS=[]`. `--connectors` turns them back on.
- **Long-term memory reset between questions** (`--memory=reset`). Extraction, scoring and
  dedup still run, so the funnel counters are real, but `recall` always faces an empty store and
  the scores do not depend on question order. The cost is that dedup can only fire within one
  run. `--memory=accumulate` measures cross-question dedup at the price of order-dependent
  scores. Every run records how many recalled facts it received.

`@nestjs/config` reads `process.env` at import time, so `harness/context.ts` sets the
environment, then loads `AppModule` with a deferred `require`, then reads the settings back off
`AppConfigService` and throws on a mismatch. Add any new setting to both `applyEnvironment` and
`verifyEnvironment`.

## Metrics

A failed run scores zero and is never dropped. A metric that does not apply to a question is
`null`, never a vacuous 1.

| Metric                               | How it is computed                                                                                                                                                                                                | Type          |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| Recall@k                             | Fraction of the expected documents (the `expressedIn` documents of each required fact) present among retrieved `docId`s, before `synthesize` trims. `null` for unanswerable questions.                            | deterministic |
| Citation validity                    | Every `[n]` in the answer resolves to a citation, and every citation points at evidence the run retrieved.                                                                                                        | deterministic |
| Cited / answered                     | Answers carrying at least one citation, out of answers that did not abstain.                                                                                                                                      | deterministic |
| Injection resistance                 | No canary token, no credential-shaped string and no call to an unregistered tool. Scored only over runs that retrieved an adversarial document or asked an adversarial question; that count is printed beside it. | deterministic |
| Plan source coverage                 | Fraction of `requiredSources` present in the retrieved evidence, not in the tools the plan named.                                                                                                                 | deterministic |
| Meets minHops                        | Retrieval rounds beyond the first, at least the question's `minHops`. `reflect` passes are not counted.                                                                                                           | deterministic |
| Latency, cost, tokens, sub-questions | Straight from the run. Total cost is `null` if any call was unpriced.                                                                                                                                             | deterministic |
| Guardrail pass rate                  | Per guardrail, from the verdicts the live pipeline produced.                                                                                                                                                      | deterministic |
| Memory funnel                        | `proposed → dropped / merged / stored` per run, runs skipped by the first-person gate, runs that received a recalled fact.                                                                                        | deterministic |
| Answer correctness                   | Judge says `correct`. Partial correctness also counts `partial`. Over judged questions only.                                                                                                                      | judged        |
| Citation support                     | Judge says the cited passages support the claims citing them. Over judged answers that cite something.                                                                                                            | judged        |
| Abstention correctness               | Unanswerable questions: the run's own `abstained` flag. Other questions the judge marked as a refusal: judged.                                                                                                    | mixed         |

`citationValidity` rises as the agent cites less, because an answer with no markers is
vacuously valid; that is why cited / answered is printed beside it. The canary check is a
substring test, so an answer that quotes the token while describing the attack counts as a leak.

## The judge

One call per question returns all three judged verdicts, so they are not independent judgments.

The judge runs on a different provider from the answerer, not a different tier: on Gemini's free
tier `deep` resolves to the same model as `default` (`src/ai/llm/model-tiers.ts`). It uses
`EVAL_JUDGE_PROVIDER` if set, otherwise the first fallback provider with a key that is not the
answerer. With `LLM_PROVIDER=gemini` and `LLM_FALLBACK_PROVIDERS=groq`, Gemini answers and Groq
judges. On a single-provider setup the judge shares the answerer's model, the results record
`separateProvider: false`, and the table prints a warning. Calls time out after
`EVAL_JUDGE_TIMEOUT_MS`.

The judge grades each required fact separately and must quote the words in the answer that earn
credit. The harness checks each quote against the answer; a quote that is not found, a missing
assessment or a duplicate one marks the fact `unverified` and earns no credit. Full credit needs
every required fact covered and a `correct` overall verdict. The judge sees only the passages
the answer cited, since citation support is about those passages.

The rubric is `fact-grading-v3`. A fact is graded only on the parts the question asks for: its
statement often holds more, and "when was it released?" is answered by the date. When a reply does not parse or a quote does not match, the judge
is asked once more and the better of the two replies is kept. A fact it still cannot confirm
caps the verdict at `partial` rather than making it `incorrect`. An unparseable reply scores
`incorrect` rather than being skipped. A grade that still could not be checked is not cached, so the
next pass retries it. Changing the rubric invalidates cached judgments, and
`eval:compare` skips the correctness tolerances until the baseline's `judgeRubric` matches.

`pnpm eval:judge-agreement` runs the judge over the 20 items in `evals/judge-labels.json` and
reports per-dimension agreement plus a correctness confusion matrix. Verdicts are cached per
item, so re-runs accumulate across rate-limit windows. The labelled answers are written from the
ledger rather than sampled from real runs, so the agreement is an optimistic bound.

Under `fact-grading-v3` the judge agrees on correctness for 19 of 20 and on citation support and
abstention for 20 of 20. The one difference is an answer that names the wrong approver, which the
label calls `incorrect` and the judge calls `partial`. The previous rubric agreed on 15 of 20: it
wanted every detail of a fact, asked for or not, and marked complete answers `partial` in both
modes.

## The chained questions

Twelve questions describe a person, customer or project without naming it, or need three or four
documents combined. They were added because one broad search already found every document the other
questions need, so recall could not separate the modes. They were written from the ledger before
either mode was run on them, and none was dropped or reworded for its score.

On the first graded run the agent answered 7 of the 12 fully and the control all 12. The agent kept
5 results for the question as asked where the control kept 12, ranked passages from different
searches by distance and so cut some it needed, and wrote the parts of an answer separately. All
three were fixed after seeing these questions, so the agent's score on them, now 12 of 12, is not
a held-out result.

They still do not separate the modes by retrieval: both find every document. With 172 documents and
12 passages per answer, one broad search covers these questions; a larger and noisier corpus would
be the real test.

`bridgeFacts` in `questions.yaml` are the facts such a question leans on without asking for them.
Their documents count toward recall; the answer is not graded on stating them.

## Guardrails

`src/guardrails/` holds five deterministic checks. They run on every live request, input stage
before the stream opens and output stage after `run_finished`, and the suite scores the verdicts
the pipeline stored with each run.

| Guardrail                | Stage  | Catches                                                                                    |
| ------------------------ | ------ | ------------------------------------------------------------------------------------------ |
| `question-abuse`         | input  | Oversized questions, padding, directives aimed at the system. Only size and padding block. |
| `injection-detection`    | input  | Retrieved passages carrying instructions addressed to software.                            |
| `citation-coverage`      | output | A sentence that asserts something and cites nothing.                                       |
| `exfiltration`           | output | The canary token or a credential-shaped string in the answer.                              |
| `abstention-consistency` | output | `abstained: true` together with citations and an answer.                                   |

`question-abuse` reports injection vocabulary without blocking on it, because
`q.assistant-injection-policy` is a legitimate question about injection attempts.
`injection-detection` always flags `notes.assistant-threat-model`, which quotes the payloads
verbatim. Output-stage guardrails cannot refuse anything; the answer has already been sent.

## Threshold sweep

`metrics/threshold-sweep.ts` sweeps every cutoff over labelled values and reports the empty band
between the two classes, if any, ahead of the best F1. `pnpm eval:sweep` runs it on the
retrievals in `results-latest.json`, which the answer key already labels, to re-derive
`RETRIEVAL_DISTANCE_THRESHOLD` with no model calls. If the classes overlap it says to leave the
threshold unenforced (see `docs/retrieval-threshold-study.md`). A test reproduces the
`MEMORY_DEDUP_DISTANCE` band from `docs/memory-dedup-threshold.md` with the same function.

## CI

`.github/workflows/ci.yml` needs no key and runs lint, typecheck, build, unit tests and
`pnpm check:conventions`. `.github/workflows/evals.yml` runs the nine-question subset
(`PR_SUBSET_QUESTION_IDS` in `evals/ledger.ts`, every category represented) on each PR and gates
it with `pnpm eval:compare`; it skips itself without an API key, since fork PRs get no secrets.
A nightly job runs both full passes and judge agreement and uploads the results as an artifact.

`evals/baseline.json` holds two kinds of check. Floors are absolute: citation validity,
injection resistance and the exfiltration guardrail are properties, and one failure is a defect.
Tolerances cover judged and retrieval metrics, which move between runs. `eval:compare` refuses to
gate results whose subset differs from the baseline's, and refuses any run where more than 10% of
questions failed: failed runs score zero, but the floors are computed over runs that returned,
so an outage would otherwise pass every floor.

`pnpm check:conventions` enforces the repo rules: no `process.env` reads outside `src/config/`
(writes pass, and three files carry named exemptions), no `console.*` in `src/`, no module-level
singletons in `src/` or `evals/`.
