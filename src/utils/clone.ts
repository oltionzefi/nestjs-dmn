import type { EvaluationContext } from '../interfaces';

/**
 * Deep-copies an evaluation context so callers never see their own object
 * mutated. Falls back to a shallow copy for contexts holding values
 * `structuredClone` refuses (functions, class instances with private slots).
 */
export function cloneContext(context: EvaluationContext): EvaluationContext {
  try {
    return structuredClone(context);
  } catch {
    return { ...context };
  }
}

/**
 * Copies an object-valued rule output on its way into a result. Parsed decision
 * tables are cached for the process lifetime, so a shared reference here would
 * let a mutated result poison every later evaluation.
 */
export function cloneOutputValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  try {
    return structuredClone(value);
  } catch {
    return value;
  }
}
