// BM25 rather than embeddings: DEMO_MODE needs no connector credentials, and a real
// Obsidian server does keyword search too.

/** Standard BM25 parameters, untuned. */
const K1 = 1.2;
const B = 0.75;

export interface VaultNote {
  /** Vault-relative; the note's `evidenceId` ref. */
  path: string;
  title: string;
  text: string;
}

export interface VaultHit extends VaultNote {
  /** 0..1; the best hit in a result set always scores 1. */
  score: number;
}

/** So `[[helios-billing]]` matches a search for "helios billing". */
export function tokenise(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 1);
}

export function searchVault(notes: VaultNote[], query: string, topK: number): VaultHit[] {
  const terms = [...new Set(tokenise(query))];
  if (terms.length === 0 || notes.length === 0) return [];

  const documents = notes.map((note) => ({
    note,
    tokens: tokenise(`${note.title} ${note.text}`),
  }));

  const averageLength =
    documents.reduce((total, document) => total + document.tokens.length, 0) / documents.length;

  const documentFrequency = new Map<string, number>();
  for (const term of terms) {
    const count = documents.filter((document) => document.tokens.includes(term)).length;
    documentFrequency.set(term, count);
  }

  const scored = documents.map(({ note, tokens }) => {
    const counts = new Map<string, number>();
    for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);

    let score = 0;
    for (const term of terms) {
      const frequency = counts.get(term) ?? 0;
      if (frequency === 0) continue;

      const n = documentFrequency.get(term) ?? 0;
      const idf = Math.log(1 + (documents.length - n + 0.5) / (n + 0.5));
      const normalisation = K1 * (1 - B + (B * tokens.length) / averageLength);
      score += idf * ((frequency * (K1 + 1)) / (frequency + normalisation));
    }

    return { note, score };
  });

  const hits = scored.filter((entry) => entry.score > 0).sort((a, b) => b.score - a.score);
  if (hits.length === 0) return [];

  // BM25 is unbounded and only comparable within a query; `calibrateDistance` wants 0..1.
  const best = hits[0].score;
  return hits.slice(0, topK).map(({ note, score }) => ({ ...note, score: score / best }));
}
