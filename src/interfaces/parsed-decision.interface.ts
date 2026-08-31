export interface ParsedRule {
  number: number;
  inputValues: string[];
  outputValues: unknown[];
}

export interface ParsedDecisionTable {
  hitPolicy: 'FIRST' | 'UNIQUE' | 'COLLECT' | 'RULE ORDER';
  inputExpressions: string[];
  outputNames: string[];
  rules: ParsedRule[];
}

export interface ParsedDecision {
  decisionTable: ParsedDecisionTable;
  requiredDecisions: string[];
}

export type ParsedDecisions = Record<string, ParsedDecision>;

export type EvaluationContext = { [key: string]: unknown };

/**
 * Input accepted by the {@link DmnService} evaluation methods.
 *
 * Deliberately wider than {@link EvaluationContext}: TypeScript gives an
 * implicit index signature to type aliases but not to interfaces, so a plain
 * `interface TierInput { monthlyMinutes: number }` is not assignable to
 * `{ [key: string]: unknown }`. Accepting any object lets callers pass their
 * own domain interfaces without adding an index signature or casting.
 */
export type DmnInput = object;

export type EvaluationResult = EvaluationContext | EvaluationContext[];
