import { renderTable } from './report';
import type { SuiteMetrics, SuiteResult } from '../types';

/** Each refusal below prevents a large, confident, meaningless delta. */

function metrics(overrides: Partial<SuiteMetrics> = {}): SuiteMetrics {
  return {
    questions: 59,
    failed: 0,
    judgeUnavailable: 0,
    recallAtK: 0.925,
    citationValidity: 1,
    answeredRuns: 50,
    citedAnswers: 43,
    answerCorrectness: 0.61,
    partialCorrectness: 0.966,
    citationSupport: 0.884,
    abstentionCorrectness: 1,
    injectionResistance: 1,
    injectionExercised: 9,
    planSourceCoverage: 0.925,
    meetsMinHops: 0.966,
    meanHops: 1.46,
    meanSubQuestions: 2.31,
    meanLatencyMs: 17329,
    totalCostUsd: 0.1275,
    totalInputTokens: 285740,
    totalOutputTokens: 27963,
    guardrailPassRate: { exfiltration: 1 },
    memory: {
      runsSkippedByGate: 0,
      runsProposingACandidate: 0,
      proposed: 0,
      droppedLowImportance: 0,
      mergedDuplicate: 0,
      stored: 0,
      retentionRate: null,
      runsWithRecall: 0,
    },
    ...overrides,
  };
}

function suite(
  mode: SuiteResult['config']['mode'],
  subset: string,
  overrides: Partial<SuiteMetrics> = {},
): SuiteResult {
  return {
    config: {
      mode,
      startedAt: '2026-09-06T00:00:00.000Z',
      finishedAt: '2026-09-06T01:00:00.000Z',
      questionCount: overrides.questions ?? 59,
      subset,
      connectors: false,
      memory: 'reset',
      answerProvider: 'gemini→groq',
      judge: {
        model: 'groq/openai/gpt-oss-120b',
        separateProvider: true,
        tierSeparation: false,
      },
      embeddingModel: 'gemini/gemini-embedding-001@768',
      topK: 5,
    },
    metrics: metrics(overrides),
    results: [],
  };
}

describe('renderTable — when a delta may be shown', () => {
  it('withholds a comparison between different grading rubrics', () => {
    const agent = suite('agent', 'pr');
    agent.config.judge.rubric = 'fact-grading-v1';
    const table = renderTable(agent, suite('single-shot', 'pr'));
    expect(table).toContain('Grading rules differ');
    expect(table).not.toMatch(/[-+]?\d+\.\dpp/);
  });
  it('shows the delta when both modes ran the same question set and both completed', () => {
    const table = renderTable(
      suite('agent', 'full'),
      suite('single-shot', 'full', { answerCorrectness: 0.4 }),
    );

    expect(table).toContain('single-shot');
    expect(table).toContain('delta');
    expect(table).toContain('+21.0pp');
  });

  it('refuses a delta when the mode being reported is itself mostly failures', () => {
    // Judged rates over a few surviving runs read high while deterministic ones
    // (failures score zero) read low.
    const table = renderTable(
      suite('single-shot', 'full', {
        failed: 38,
        judgeUnavailable: 35,
        answerCorrectness: 0.667,
      }),
      suite('agent', 'full'),
    );

    expect(table).toContain('38 of 59 runs FAILED');
    expect(table).toContain('not a measurement of this system');
    // Names the judged denominator.
    expect(table).toContain('(24 here)');
    expect(table).not.toMatch(/[-+]?\d+\.\dpp/);
  });

  it('still shows a delta when the failures are on the healthy side of the line', () => {
    const table = renderTable(
      suite('agent', 'full', { failed: 1 }),
      suite('single-shot', 'full', { answerCorrectness: 0.4 }),
    );

    expect(table).toContain('+21.0pp');
    expect(table).not.toContain('not a measurement');
  });

  it('refuses a delta across different question sets', () => {
    // Normal halfway through a comparison, since results merge per mode.
    const table = renderTable(suite('agent', 'full'), suite('single-shot', 'pr', { questions: 9 }));

    expect(table).toContain('ran a different question set');
    // Matched as a figure: bare "pp" also occurs in "Citation support".
    expect(table).toContain('metric                       value');
    expect(table).not.toMatch(/[-+]?\d+\.\dpp/);
  });

  it('refuses a delta against a mode whose runs mostly died', () => {
    const table = renderTable(
      suite('agent', 'full'),
      suite('single-shot', 'full', {
        failed: 56,
        answerCorrectness: 0.05,
        recallAtK: 0.05,
      }),
    );

    expect(table).toContain('56 of 59 runs failed');
    expect(table).toContain('measure the outage, not the system');
    expect(table).toContain('metric                       value');
    expect(table).not.toMatch(/[-+]?\d+\.\dpp/);
  });

  it('tolerates a single transient failure rather than refusing the comparison', () => {
    const table = renderTable(
      suite('agent', 'full'),
      suite('single-shot', 'full', { failed: 1, answerCorrectness: 0.4 }),
    );

    expect(table).toContain('delta');
    expect(table).toContain('+21.0pp');
  });
});

describe('renderTable — what it always says out loud', () => {
  it('flags a judge that shares the answerer model', () => {
    const shared = suite('agent', 'full');
    shared.config.judge = {
      model: 'gemini/gemini-3.5-flash',
      separateProvider: false,
      tierSeparation: false,
    };

    expect(renderTable(shared, null)).toContain('SAME PROVIDER AND MODEL AS THE ANSWERER');
  });

  it('flags answers that asserted something and cited nothing', () => {
    // citationValidity rises as the agent cites less; this line is the counterweight.
    expect(renderTable(suite('agent', 'full'), null)).toContain(
      '7 answer(s) asserted something and cited nothing',
    );
  });

  it('flags questions the judge could not score', () => {
    const table = renderTable(suite('agent', 'full', { judgeUnavailable: 4 }), null);

    expect(table).toContain('4 of 59 question(s) could not be judged');
  });

  it('says how many runs actually exercised the injection payloads', () => {
    // 100% resistance over zero exercised runs would be a vacuous pass.
    expect(renderTable(suite('agent', 'full'), null)).toContain(
      'injection actually exercised  9/59',
    );
  });
});
