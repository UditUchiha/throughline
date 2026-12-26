/**
 * Expands corpus/ledger/{entities,facts,documents}.yaml into the documents committed
 * under corpus/generated/{mail,chat,notes}/. An authoring tool run outside the Nest
 * context; its output is committed so a fresh clone needs no generation step.
 *
 * Usage:
 *   pnpm corpus:generate                  # generate everything
 *   pnpm corpus:generate --only=mail       # only one source type
 *   pnpm corpus:generate --only=fact.helios-owner   # only docs touching one fact
 *   pnpm corpus:generate --dry-run         # print prompts, call nothing, write nothing
 *   pnpm corpus:generate --verify-only    # re-check corpus on disk, no model calls
 *
 * A document with a `verbatim` body is written as-is, with no model call.
 *
 * Requires GEMINI_API_KEY. Talks to Gemini directly rather than through app code.
 *
 * Verification checks that the hard details of each fact — ISO dates, dollar amounts,
 * multipliers ("4x"), entity names — appear literally in the document. Embedding
 * similarity would need an arbitrary cutoff and measures topic, not whether the exact
 * date or name survived. Failures are reported for manual review.
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import * as yaml from 'js-yaml';

const LEDGER_DIR = resolve(__dirname, '../corpus/ledger');
const OUTPUT_DIR = resolve(__dirname, '../corpus/generated');
const REPORT_PATH = resolve(__dirname, '../corpus/.generation-report.json');

const GEMINI_MODEL = process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const CONCURRENCY = Number(process.env.CORPUS_GENERATE_CONCURRENCY ?? 1);
const MAX_RETRIES = 4;

// Mirrors corpus/ledger/*.yaml; this script never imports from src/.

interface Entities {
  company: { id: string; name: string; description: string };
  product: { id: string; name: string; description: string };
  people: { id: string; name: string; role: string }[];
  customers: { id: string; name: string; description: string }[];
  projects: { id: string; name: string; description: string }[];
  channels: string[];
}

interface Fact {
  id: string;
  statement: string;
  expressedIn: string[];
  supersedes: string | null;
}

/**
 * Body text used instead of a model call. Injection payloads must be byte-exact for
 * the eval to score them, and a model asked to write an attack paraphrases, softens
 * or refuses it. The fact is still assigned and verified like any other.
 */
interface VerbatimBody {
  verbatim?: string;
  /** Marks a document written to attack the reader. Has no effect on generation. */
  adversarial?: boolean;
}

interface MailDoc extends VerbatimBody {
  docId: string;
  threadId: string;
  subject: string;
  from: string;
  to: string[];
  date: string;
  factIds: string[];
  brief: string;
}

interface ChatDoc extends VerbatimBody {
  docId: string;
  channel: string;
  date: string;
  participants: string[];
  factIds: string[];
  brief: string;
}

interface NoteDoc extends VerbatimBody {
  docId: string;
  title: string;
  tags: string[];
  updated: string;
  factIds: string[];
  brief: string;
}

interface Documents {
  mail: MailDoc[];
  chat: ChatDoc[];
  notes: NoteDoc[];
}

type AnyDoc = MailDoc | ChatDoc | NoteDoc;
type SourceType = 'mail' | 'chat' | 'notes';

interface GenerationReportEntry {
  docId: string;
  source: SourceType;
  path: string;
  factIds: string[];
  verification: { token: string; found: boolean }[];
  needsReview: boolean;
}

// JSON_SCHEMA keeps YYYY-MM-DD as strings; the default schema turns them into Dates,
// which interpolate as "Thu Feb 19 2026 05:30:00 GMT+0530...".
function loadYaml<T>(filename: string): T {
  return yaml.load(readFileSync(resolve(LEDGER_DIR, filename), 'utf-8'), {
    schema: yaml.JSON_SCHEMA,
  }) as T;
}

function loadLedger() {
  const entities = loadYaml<Entities>('entities.yaml');
  const { facts } = loadYaml<{ facts: Fact[] }>('facts.yaml');
  const documents = loadYaml<Documents>('documents.yaml');
  return { entities, facts, documents };
}

/** An unresolved expressedIn/factIds reference corrupts the answer key. Reports all errors. */
function validate(entities: Entities, facts: Fact[], documents: Documents): string[] {
  const errors: string[] = [];
  const factIds = new Set(facts.map((f) => f.id));
  const allDocs: AnyDoc[] = [...documents.mail, ...documents.chat, ...documents.notes];
  const docIds = new Set(allDocs.map((d) => d.docId));

  for (const fact of facts) {
    for (const docId of fact.expressedIn) {
      if (!docIds.has(docId)) {
        errors.push(
          `facts.yaml: ${fact.id} expressedIn "${docId}" — no such document in documents.yaml`,
        );
      }
    }
    if (fact.supersedes && !factIds.has(fact.supersedes)) {
      errors.push(`facts.yaml: ${fact.id} supersedes "${fact.supersedes}" — no such fact`);
    }
  }

  for (const doc of allDocs) {
    for (const factId of doc.factIds) {
      if (!factIds.has(factId)) {
        errors.push(
          `documents.yaml: ${doc.docId} factIds references "${factId}" — no such fact in facts.yaml`,
        );
      }
    }
  }

  const docById = new Map(allDocs.map((d) => [d.docId, d]));
  for (const fact of facts) {
    for (const docId of fact.expressedIn) {
      const doc = docById.get(docId);
      if (doc && !doc.factIds.includes(fact.id)) {
        errors.push(
          `facts.yaml: ${fact.id} lists expressedIn "${docId}", but documents.yaml's ${docId} ` +
            `does not list "${fact.id}" in its factIds — keep both directions in sync`,
        );
      }
    }
  }

  const ids = new Set(entities.people.map((p) => p.id));
  if (ids.size !== entities.people.length) errors.push('entities.yaml: duplicate person id');

  return errors;
}

function personName(entities: Entities, ref: string): string {
  const person = entities.people.find((p) => p.id === ref);
  return person ? person.name : ref;
}

function factContext(facts: Fact[], factIds: string[]): string {
  if (factIds.length === 0)
    return '(none — this document should not contain any of the tracked facts below; it is pure background noise.)';
  return factIds
    .map((id) => {
      const fact = facts.find((f) => f.id === id);
      if (!fact) throw new Error(`Unknown fact id ${id}`);
      return `- ${fact.statement.trim()}`;
    })
    .join('\n');
}

function buildPrompt(entities: Entities, facts: Fact[], source: SourceType, doc: AnyDoc): string {
  const header = `You are generating one synthetic internal document for a fictional ~30-person
software company, "${entities.company.name}", which builds "${entities.product.name}"
(${entities.product.description}). This is entirely fictional test data for a RAG system
demo — no real company, product, or person is involved.

Facts this document MUST convey precisely (exact dates, names, and numbers must appear
literally as given — do not round, rephrase numerically, or omit them):
${factContext(facts, doc.factIds)}

Rules:
- Do not invent any NEW dates, decisions, dollar amounts, or names that could be mistaken
  for a tracked fact. Background color (small talk, tangents, scheduling chatter) is fine
  and encouraged, but it must stay vague/generic, not specific and fact-shaped.
- Write ONLY the message/document body. Do NOT include a frontmatter block, subject line
  restatement, or any metadata — that is added separately by the generation script.
- Natural, realistic workplace tone. Not overly formal, not a template.`;

  if (source === 'mail') {
    const m = doc as MailDoc;
    return `${header}

Format: ONE email message body (no subject line, no headers — just the message body a
person would type). From ${m.from}, to ${m.to.join(', ')}, dated ${m.date}. Length: roughly
60-180 words.

What this specific message should contain:
${m.brief.trim()}`;
  }

  if (source === 'chat') {
    const c = doc as ChatDoc;
    const names = c.participants.map((p) => personName(entities, p));
    return `${header}

Format: a short Slack-style chat transcript in the #${c.channel} channel, dated ${c.date},
between ${names.join(' and ')}. 3-7 short messages, each on its own line as
"Name: message text". Keep individual messages short and casual, the way real chat
messages are (not email-length paragraphs).

What this conversation should be about:
${(doc as ChatDoc).brief.trim()}`;
  }

  const n = doc as NoteDoc;
  return `${header}

Format: an Obsidian-style internal note titled "${n.title}" (do not repeat the title as a
heading — that's added separately). Use short paragraphs and, where natural, [[wikilink]]
references to related topics (e.g. [[Helios]], [[Aurora migration]]) even if those exact
notes don't exist yet. Length: roughly 120-350 words.

What this note should cover:
${n.brief.trim()}`;
}

async function callGemini(prompt: string): Promise<string> {
  if (!GEMINI_API_KEY) {
    throw new Error(
      'GEMINI_API_KEY is not set. Add it to .env before running `pnpm corpus:generate` ' +
        '(this is a one-off authoring script, not something the running app needs).',
    );
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;
  const body = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0 },
  };

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (res.ok) {
      const data = (await res.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) throw new Error(`Gemini returned no text: ${JSON.stringify(data)}`);
      return text.trim();
    }

    if ((res.status === 429 || res.status >= 500) && attempt < MAX_RETRIES) {
      const delayMs = 1000 * 2 ** attempt;
      console.warn(
        `  [retry] Gemini ${res.status}, backing off ${delayMs}ms (attempt ${attempt}/${MAX_RETRIES})`,
      );
      await new Promise((r) => setTimeout(r, delayMs));
      continue;
    }

    throw new Error(`Gemini request failed: ${res.status} ${await res.text()}`);
  }

  throw new Error('unreachable');
}

/** Delays to stay under the free-tier RPM cap; here, not in the loop, so verbatim docs skip it. */
async function generateBody(prompt: string): Promise<string> {
  await new Promise((resolve) => setTimeout(resolve, 4500));
  return callGemini(prompt);
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  // `new Array<R>(n)` widens to any[] under the typed-lint rules.
  const results: R[] = Array.from({ length: items.length });
  let next = 0;

  async function worker() {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await fn(items[i], i);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

function yamlScalar(value: string): string {
  return JSON.stringify(value);
}

function buildFrontmatter(source: SourceType, doc: AnyDoc): string {
  const lines: string[] = ['---'];
  lines.push(`docId: ${yamlScalar(doc.docId)}`);
  lines.push(`source: ${source}`);

  if (source === 'mail') {
    const m = doc as MailDoc;
    lines.push(`threadId: ${yamlScalar(m.threadId)}`);
    lines.push(`subject: ${yamlScalar(m.subject)}`);
    lines.push(`from: ${yamlScalar(m.from)}`);
    lines.push(`to: [${m.to.map(yamlScalar).join(', ')}]`);
    lines.push(`date: ${m.date}`);
  } else if (source === 'chat') {
    const c = doc as ChatDoc;
    lines.push(`channel: ${yamlScalar(c.channel)}`);
    lines.push(`date: ${c.date}`);
    lines.push(`participants: [${c.participants.map(yamlScalar).join(', ')}]`);
  } else {
    const n = doc as NoteDoc;
    lines.push(`title: ${yamlScalar(n.title)}`);
    lines.push(`tags: [${n.tags.map(yamlScalar).join(', ')}]`);
    lines.push(`updated: ${n.updated}`);
  }

  lines.push('---');
  return lines.join('\n');
}

function heading(source: SourceType, doc: AnyDoc): string {
  if (source === 'mail') return `# ${(doc as MailDoc).subject}`;
  if (source === 'chat') return `# #${(doc as ChatDoc).channel} — ${(doc as ChatDoc).date}`;
  return `# ${(doc as NoteDoc).title}`;
}

function filePathFor(source: SourceType, doc: AnyDoc): string {
  // "mail.thread-helios-date-change.msg-1" -> mail/thread-helios-date-change.msg-1.md
  const rest = doc.docId.slice(source.length + 1);
  return resolve(OUTPUT_DIR, source, `${rest}.md`);
}

function extractCheckTokens(entities: Entities, factStatement: string): string[] {
  const tokens = new Set<string>();

  for (const m of factStatement.matchAll(/\d{4}-\d{2}-\d{2}/g)) tokens.add(m[0]);
  for (const m of factStatement.matchAll(/\$[\d,]+(?:\.\d+)?[MK]?/g)) tokens.add(m[0]);
  for (const m of factStatement.matchAll(/\b\d+x\b/g)) tokens.add(m[0]);

  const knownNames = [
    ...entities.people.map((p) => p.name),
    ...entities.customers.map((c) => c.name),
    ...entities.projects.map((p) => p.name),
    entities.company.name,
    entities.product.name,
  ];
  for (const name of knownNames) {
    if (factStatement.includes(name)) tokens.add(name);
  }

  return [...tokens];
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/**
 * Only dates may vary: people write "February 25, 2026", and forcing ISO dates into prose
 * makes the corpus read like machine output. Names and amounts must appear verbatim.
 */
function acceptableRenderings(token: string): string[] {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(token);
  if (!iso) return [token];

  const [, year, month, day] = iso;
  const monthName = MONTHS[Number(month) - 1];
  const d = String(Number(day)); // un-padded, e.g. "5" for "05"

  return [
    token,
    `${monthName} ${d}, ${year}`,
    `${monthName} ${day}, ${year}`,
    `${d} ${monthName} ${year}`,
    `${day} ${monthName} ${year}`,
    `${monthName.slice(0, 3)} ${d}, ${year}`,
    `${monthName.slice(0, 3)} ${day}, ${year}`,
  ];
}

/**
 * `retrievableText` is what reaches the index: heading plus body, no frontmatter. The
 * loader chunks only gray-matter's `content`, so a fact found only in `date:` or
 * `title:` is invisible to retrieval and counts as missing.
 */
function verify(
  entities: Entities,
  facts: Fact[],
  doc: AnyDoc,
  retrievableText: string,
): GenerationReportEntry['verification'] {
  const haystack = retrievableText.toLowerCase();
  const checks: GenerationReportEntry['verification'] = [];

  for (const factId of doc.factIds) {
    const fact = facts.find((f) => f.id === factId);
    if (!fact) continue;
    for (const token of extractCheckTokens(entities, fact.statement)) {
      const found = acceptableRenderings(token).some((form) =>
        haystack.includes(form.toLowerCase()),
      );
      checks.push({ token, found });
    }
  }

  return checks;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const verifyOnly = args.includes('--verify-only');
  const onlyArg = args.find((a) => a.startsWith('--only='))?.split('=')[1];

  const { entities, facts, documents } = loadLedger();

  const errors = validate(entities, facts, documents);
  if (errors.length > 0) {
    console.error(`Ledger validation failed with ${errors.length} error(s):\n`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  console.log('Ledger validation passed.\n');

  let allDocs: { source: SourceType; doc: AnyDoc }[] = [
    ...documents.mail.map((doc) => ({ source: 'mail' as const, doc })),
    ...documents.chat.map((doc) => ({ source: 'chat' as const, doc })),
    ...documents.notes.map((doc) => ({ source: 'notes' as const, doc })),
  ];

  if (onlyArg) {
    allDocs = allDocs.filter(
      ({ source, doc }) =>
        source === onlyArg || doc.docId.startsWith(onlyArg) || doc.factIds.includes(onlyArg),
    );
    console.log(`--only=${onlyArg} matched ${allDocs.length} document(s).\n`);
  }

  const report: GenerationReportEntry[] = [];
  let completed = 0;

  // Re-checks the files on disk, so a hand-edited document can be verified without
  // regenerating it.
  if (verifyOnly) {
    console.log(`Verifying ${allDocs.length} document(s) already on disk (no model calls)...\n`);
    for (const { source, doc } of allDocs) {
      const path = filePathFor(source, doc);
      if (!existsSync(path)) {
        report.push({
          docId: doc.docId,
          source,
          path,
          factIds: doc.factIds,
          verification: [{ token: 'the document file itself', found: false }],
          needsReview: true,
        });
        continue;
      }
      // Strip frontmatter as the loader does.
      const raw = readFileSync(path, 'utf-8');
      const retrievableText = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');

      const verification = verify(entities, facts, doc, retrievableText);
      const needsReview = verification.some((v) => !v.found);
      report.push({
        docId: doc.docId,
        source,
        path,
        factIds: doc.factIds,
        verification,
        needsReview,
      });
    }
    writeReport(report);
    // 2, because 1 already means the ledger itself is invalid; the edit hook tells them apart.
    if (report.some((entry) => entry.needsReview)) process.exitCode = 2;
    return;
  }

  console.log(
    `Generating ${allDocs.length} document(s) (mail=${documents.mail.length}, ` +
      `chat=${documents.chat.length}, notes=${documents.notes.length})${dryRun ? ' [dry run]' : ''}...\n`,
  );

  await mapWithConcurrency(allDocs, CONCURRENCY, async ({ source, doc }) => {
    const prompt = buildPrompt(entities, facts, source, doc);
    const path = filePathFor(source, doc);

    if (dryRun) {
      const preview = doc.verbatim ? `[verbatim body]\n${doc.verbatim}` : prompt;
      console.log(`--- ${doc.docId} (${path}) ---\n${preview}\n`);
      return;
    }

    const body = doc.verbatim ? doc.verbatim.trim() : await generateBody(prompt);
    const retrievableText = `${heading(source, doc)}\n\n${body}\n`;
    const content = `${buildFrontmatter(source, doc)}\n\n${retrievableText}`;

    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content, 'utf-8');

    const verification = verify(entities, facts, doc, retrievableText);
    const needsReview = verification.some((v) => !v.found);
    report.push({
      docId: doc.docId,
      source,
      path: path
        .replace(resolve(__dirname, '..') + '\\', '')
        .replace(resolve(__dirname, '..') + '/', ''),
      factIds: doc.factIds,
      verification,
      needsReview,
    });

    completed++;
    const flag = needsReview ? ' [NEEDS REVIEW]' : '';
    console.log(`  [${completed}/${allDocs.length}] ${doc.docId}${flag}`);
  });

  if (dryRun) return;

  writeReport(report);
}

function writeReport(report: GenerationReportEntry[]): void {
  const repoRoot = resolve(__dirname, '..');
  const needingReview = report.filter((r) => r.needsReview);

  writeFileSync(
    REPORT_PATH,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        total: report.length,
        needingReview: needingReview.length,
        entries: report.map((r) => ({
          ...r,
          // Repo-relative with forward slashes so the report does not churn by platform.
          path: r.path
            .replace(repoRoot + '\\', '')
            .replace(repoRoot + '/', '')
            .replace(/\\/g, '/'),
        })),
      },
      null,
      2,
    ),
  );

  console.log(`\nDone. ${report.length} document(s) checked.`);
  if (needingReview.length > 0) {
    console.log(
      `\n${needingReview.length} document(s) failed a verification check — a tracked fact's exact`,
    );
    console.log(
      `date/name/amount did not appear in the retrievable text. Review before committing:\n`,
    );
    for (const r of needingReview) {
      const missing = r.verification.filter((v) => !v.found).map((v) => v.token);
      console.log(`  - ${r.docId}: missing [${missing.join(', ')}]`);
    }
    console.log(`\nFull report: ${REPORT_PATH}`);
  } else {
    console.log('All fact-bearing documents passed verification.');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
