import { mintEvidenceId } from '../../agent/citations';
import { toRetrievedChunks, type McpToolResult } from './mcp-results';

const options = { namespace: 'obsidian', source: 'notes' as const, topK: 5 };

describe('toRetrievedChunks', () => {
  it('reads structuredContent results in the server’s order, with no distance of their own', () => {
    const result: McpToolResult = {
      structuredContent: {
        results: [
          { path: 'Projects/Helios.md', title: 'Helios', text: 'billing migration' },
          { path: 'Inbox/Scratch.md', title: 'Scratch', text: 'unsorted' },
        ],
      },
    };

    const chunks = toRetrievedChunks(result, options);

    expect(chunks.map((chunk) => chunk.articleTitle)).toEqual(['Helios', 'Scratch']);
    expect(chunks[0].distance).toBeNull();
    expect(chunks[0].source).toBe('notes');
  });

  // `mergeEvidence` dedupes by evidenceId, so a bare `1` would collide with corpus chunk 1.
  it('mints evidence ids that cannot collide with a corpus chunk id', () => {
    const chunks = toRetrievedChunks(
      { structuredContent: { results: [{ id: '1', text: 'first result' }] } },
      options,
    );

    expect(chunks[0].chunkId).toBe('obsidian:1');
    expect(mintEvidenceId(chunks[0].chunkId)).toBe('ev-obsidian:1');
    expect(mintEvidenceId(chunks[0].chunkId)).not.toBe(mintEvidenceId(1));
  });

  it('falls back to text content blocks when there is no structured output', () => {
    const result: McpToolResult = {
      content: [
        { type: 'text', text: 'first passage' },
        { type: 'image', data: 'ignored' },
        { type: 'text', text: 'second passage' },
      ],
    };

    const chunks = toRetrievedChunks(result, options);

    expect(chunks.map((chunk) => chunk.text)).toEqual(['first passage', 'second passage']);
  });

  it('derives a stable id from the text when the server supplies none', () => {
    const once = toRetrievedChunks({ content: [{ type: 'text', text: 'same' }] }, options);
    const twice = toRetrievedChunks({ content: [{ type: 'text', text: 'same' }] }, options);

    expect(once[0].chunkId).toBe(twice[0].chunkId);
  });

  // `tool_finished.error` is the only thing distinguishing failed from empty.
  it('throws on an error result rather than returning no evidence', () => {
    expect(() =>
      toRetrievedChunks(
        { isError: true, content: [{ type: 'text', text: 'vault not found' }] },
        options,
      ),
    ).toThrow('vault not found');
  });

  // An empty structured list must not fall through and turn "no results" prose into a passage.
  it('returns nothing for an explicitly empty result set, rather than the miss message', () => {
    const chunks = toRetrievedChunks(
      {
        structuredContent: { results: [] },
        content: [{ type: 'text', text: 'No matching notes.' }],
      },
      options,
    );

    expect(chunks).toEqual([]);
  });

  it('still falls through to text blocks when the structured shape is unreadable', () => {
    const chunks = toRetrievedChunks(
      {
        structuredContent: { results: [{ path: 'a.md' }] },
        content: [{ type: 'text', text: 'the real content' }],
      },
      options,
    );

    expect(chunks.map((chunk) => chunk.text)).toEqual(['the real content']);
  });

  it('caps results at topK so one chatty server cannot flood the prompt', () => {
    const results = Array.from({ length: 20 }, (_unused, i) => ({
      id: `n${i}`,
      text: `note ${i}`,
    }));

    const chunks = toRetrievedChunks({ structuredContent: { results } }, { ...options, topK: 3 });

    expect(chunks).toHaveLength(3);
  });

  it('reports no article id rather than fabricating one', () => {
    const chunks = toRetrievedChunks({ content: [{ type: 'text', text: 'passage' }] }, options);

    expect(chunks[0].articleId).toBeNull();
  });

  // Shapes real servers send, Obsidian's among them.
  describe('a server that returns JSON inside a text block', () => {
    const obsidianResult = {
      content: [
        {
          type: 'text',
          text: JSON.stringify([
            {
              filename: 'notes/alpha.md',
              score: -0.1613,
              matches: [{ context: 'first hit' }, { context: 'second hit' }],
            },
            { filename: 'notes/beta.md', score: -0.2082, matches: [{ context: 'third hit' }] },
          ]),
        },
      ],
    };

    it('reads it as a list rather than one giant passage', () => {
      const chunks = toRetrievedChunks(obsidianResult, options);

      // Two documents, separately citable — not one passage under a single citation.
      expect(chunks).toHaveLength(2);
      expect(chunks.map((chunk) => chunk.docId)).toEqual([
        'obsidian:notes/alpha.md',
        'obsidian:notes/beta.md',
      ]);
    });

    it('joins the hits within one document instead of keeping only the first', () => {
      const [first] = toRetrievedChunks(obsidianResult, options);

      expect(first.text).toContain('first hit');
      expect(first.text).toContain('second hit');
    });

    it('still reads prose that merely starts with a brace as one passage', () => {
      const chunks = toRetrievedChunks(
        { content: [{ type: 'text', text: '{not json at all' }] },
        options,
      );

      expect(chunks).toHaveLength(1);
      expect(chunks[0].text).toBe('{not json at all');
    });
  });
});
