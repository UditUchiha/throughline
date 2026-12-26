import type { Citation, Evidence } from './agent-events';

/** One readable unit of a passage: a sentence of prose, or one message in a chat log. */
export interface PassageUnit {
  speaker: string | null;
  text: string;
}

const ISO_DATE = /(\d{4})-(\d{2})-(\d{2})/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatIsoDate(iso: string): string {
  const match = ISO_DATE.exec(iso);
  if (!match) return iso;
  const month = MONTHS[Number(match[2]) - 1];
  return month ? `${Number(match[3])} ${month} ${match[1]}` : iso;
}

/** "#eng-helios — 2026-02-18" reads as "#eng-helios, 18 Feb 2026". */
export function displayTitle(title: string): string {
  return title.replace(
    /\s+[—–-]\s+(\d{4}-\d{2}-\d{2})\s*$/,
    (_, date: string) => `, ${formatIsoDate(date)}`,
  );
}

/**
 * Chunks are stored flattened: the document's own "# Title" heading is still at the
 * front, section headings are inline, and Obsidian-style [[links]] are left as typed.
 */
export function cleanPassage(text: string, title: string): string {
  let body = text.trim();
  const heading = `# ${title}`;
  if (body.startsWith(heading)) body = body.slice(heading.length);
  return body
    .replace(
      /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g,
      (_, target: string, alias?: string) => alias ?? target,
    )
    .replace(/(^|\s)#{1,6}\s+/g, '$1')
    .replace(/\s+-\s+\[[ x]\]\s+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** A speaker turn in a chat export: a capitalised one- or two-word name and a colon. */
const SPEAKER = /([A-Z][a-zA-Z'’-]+(?: [A-Z][a-zA-Z'’-]+)?): /g;

export function splitPassage(evidence: Pick<Evidence, 'source' | 'text' | 'title'>): PassageUnit[] {
  const body = cleanPassage(evidence.text, evidence.title);
  if (evidence.source === 'chat') {
    const turns = splitChat(body);
    if (turns.length > 1) return turns;
  }
  return splitSentences(body).map((text) => ({ speaker: null, text }));
}

function splitChat(body: string): PassageUnit[] {
  const starts = [...body.matchAll(SPEAKER)];
  if (starts.length === 0) return [];
  const turns: PassageUnit[] = [];
  const lead = body.slice(0, starts[0].index).trim();
  if (lead) turns.push({ speaker: null, text: lead });
  starts.forEach((match, i) => {
    const from = match.index + match[0].length;
    const to = i + 1 < starts.length ? starts[i + 1].index : body.length;
    const text = body.slice(from, to).trim();
    if (text) turns.push({ speaker: match[1], text });
  });
  return turns;
}

export function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=["“(\[]?[A-Z0-9])/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

const STOPWORDS = new Set(
  (
    'the and for that with this from was were are has have had not but its our their they them ' +
    'which who what when where why how into onto than then there also been being will would could ' +
    'should about after before over under while some any all each more most other such only own ' +
    'same very can just did does doing his her him she you your yours we us out off per via'
  ).split(' '),
);

function contentWords(text: string): Set<string> {
  const words = text.toLowerCase().match(/[a-z0-9][a-z0-9'-]*/g) ?? [];
  return new Set(words.filter((word) => word.length > 2 && !STOPWORDS.has(word)));
}

/** The answer's sentences that carry this marker, with every marker removed. */
export function claimsFor(answerText: string, marker: number): string[] {
  // "Shipped. [1] Next" cites the first sentence, so the marker goes inside its full stop.
  const inside = answerText.replace(/([.!?])((?:\s*\[\d+\])+)/g, '$2$1');
  return splitSentences(inside.replace(/\n+/g, ' '))
    .filter((sentence) => sentence.includes(`[${marker}]`))
    .map((sentence) => sentence.replace(/\s*\[\d+\]/g, '').trim());
}

/**
 * Which unit of the passage best supports a claim.
 *
 * A word-overlap guess, not a proof: the server checks that a cited passage
 * exists, not which sentence in it was used, so the reader is pointed at the
 * most likely one.
 */
export function supportingUnit(units: PassageUnit[], claim: string): number | null {
  const claimWords = contentWords(claim);
  let best: number | null = null;
  let bestScore = 0;
  units.forEach((unit, index) => {
    const words = contentWords(unit.text);
    let shared = 0;
    for (const word of words) if (claimWords.has(word)) shared += 1;
    // Long sentences share more words by chance; a mild length penalty keeps the
    // pick on the sentence that says the thing rather than the one that says most.
    const score = shared / Math.sqrt(Math.max(words.size, 4));
    if (shared >= 2 && score > bestScore) {
      best = index;
      bestScore = score;
    }
  });
  return best;
}

/** One supporting unit per claim that cites this passage, in passage order. */
export function supportingUnits(units: PassageUnit[], claims: string[]): number[] {
  const picks = claims.map((claim) => supportingUnit(units, claim));
  return [...new Set(picks.filter((pick): pick is number => pick !== null))].sort((a, b) => a - b);
}

/**
 * Cited evidence in the order the answer first cites it. `marker` is the number in the
 * answer text; `label` renumbers them 1, 2, 3 for display, since synthesis numbers
 * passages before it writes and the raw markers read out of order.
 */
export function citedEvidence(
  evidence: Evidence[],
  citations: Citation[],
  answerText = '',
): { marker: number; label: number; evidence: Evidence }[] {
  const byId = new Map(evidence.map((item) => [item.evidenceId, item]));
  const firstUse = new Map<number, number>();
  for (const match of answerText.matchAll(/\[(\d+)\]/g)) {
    const marker = Number(match[1]);
    if (!firstUse.has(marker)) firstUse.set(marker, match.index);
  }
  const position = (marker: number) => firstUse.get(marker) ?? Number.MAX_SAFE_INTEGER;
  const seen = new Set<number>();
  return [...citations]
    .sort((a, b) => position(a.marker) - position(b.marker) || a.marker - b.marker)
    .flatMap((citation) => {
      const item = byId.get(citation.evidenceId);
      if (!item || seen.has(citation.marker)) return [];
      seen.add(citation.marker);
      return [{ marker: citation.marker, evidence: item }];
    })
    .map((entry, index) => ({ ...entry, label: index + 1 }));
}
