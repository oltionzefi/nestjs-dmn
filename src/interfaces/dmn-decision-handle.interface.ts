import type { DmnInput } from './parsed-decision.interface';

/** Selects which decision inside a named source to evaluate. */
export interface DmnEvaluateOptions {
  /**
   * Required when the source holds more than one decision and declared no
   * entry decision of its own.
   */
  decisionId?: string;
}

/** A decision looked up once and bound to its input and output types. */
export interface DmnDecisionHandle<TIn extends DmnInput, TOut> {
  readonly name: string;
  evaluate(input: TIn): Promise<TOut>;
  evaluateAll(input: TIn): Promise<TOut[]>;
}
