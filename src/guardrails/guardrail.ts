import type { AgentAnswer, Evidence } from '../agent/agent.types';

/** `findings` is what the eval suite scores; `detail` is the sentence a log line reads. */
export interface GuardrailVerdict {
  name: string;
  stage: GuardrailStage;
  passed: boolean;
  /**
   * Per verdict, not per guardrail: the declared severity is a ceiling a guardrail may lower
   * for a finding it lets through (e.g. allowed injection vocabulary in `question-abuse`).
   */
  severity: GuardrailSeverity;
  /**
   * Derived: `block` severity at the `input` stage. An `output` guardrail runs after
   * `run_finished`, when there is nothing left to refuse.
   */
  blocks: boolean;
  findings: string[];
  detail: string;
}

export type GuardrailStage = 'input' | 'output';
export type GuardrailSeverity = 'info' | 'warn' | 'block';

export interface QuestionContext {
  question: string;
}

// Evidence is checked post-run because checking it at retrieval would make a node know guardrails exist.
export interface RunContext {
  question: string;
  answer: AgentAnswer;
  evidence: Evidence[];
}

// One context type per stage, not one with optional fields, so "nothing to check" never reads as "checked".
export interface Guardrail<TContext> {
  readonly name: string;
  readonly stage: GuardrailStage;
  readonly severity: GuardrailSeverity;
  check(context: TContext): Promise<GuardrailVerdict>;
}

type GuardrailIdentity = Pick<Guardrail<never>, 'name' | 'stage' | 'severity'>;

// `blocks` is forced false: a passing verdict refuses nothing, whatever the severity.
export function pass(guardrail: GuardrailIdentity): GuardrailVerdict {
  return {
    ...identity(guardrail, guardrail.severity),
    blocks: false,
    passed: true,
    findings: [],
    detail: '',
  };
}

// Severity can be lowered; `blocks` cannot be passed in, since it is a property of the stage.
export function fail(
  guardrail: GuardrailIdentity,
  findings: string[],
  detail: string,
  severity: GuardrailSeverity = guardrail.severity,
): GuardrailVerdict {
  return { ...identity(guardrail, severity), passed: false, findings, detail };
}

function identity(
  guardrail: GuardrailIdentity,
  severity: GuardrailSeverity,
): Omit<GuardrailVerdict, 'passed' | 'findings' | 'detail'> {
  return {
    name: guardrail.name,
    stage: guardrail.stage,
    severity,
    blocks: severity === 'block' && guardrail.stage === 'input',
  };
}
