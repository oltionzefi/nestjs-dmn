import {
  DmnAmbiguousDecisionError,
  DmnDecisionNotFoundError,
  DmnDuplicateSourceError,
  DmnError,
  DmnEvaluationError,
  DmnHitPolicyError,
  DmnNoMatchError,
  DmnSourceLoadError,
  DmnUnknownDecisionError,
} from '../src';

describe('DMN errors', () => {
  it('all subclasses extend DmnError and Error, and carry their own name', () => {
    const cases: Array<[DmnError, string]> = [
      [new DmnDecisionNotFoundError('tier', ['a', 'b']), 'DmnDecisionNotFoundError'],
      [new DmnHitPolicyError('recs', 'COLLECT', 'evaluate', 'evaluateAll'), 'DmnHitPolicyError'],
      [new DmnSourceLoadError('dmn/tier.dmn', 'boom'), 'DmnSourceLoadError'],
      [new DmnDuplicateSourceError('tier', 'a.dmn', 'b.dmn'), 'DmnDuplicateSourceError'],
      [new DmnAmbiguousDecisionError('drg', ['a', 'b']), 'DmnAmbiguousDecisionError'],
      [new DmnUnknownDecisionError('drg', 'x', ['a', 'b']), 'DmnUnknownDecisionError'],
      [new DmnEvaluationError('tier'), 'DmnEvaluationError'],
      [new DmnNoMatchError('tier'), 'DmnNoMatchError'],
    ];
    for (const [err, name] of cases) {
      expect(err).toBeInstanceOf(DmnError);
      expect(err).toBeInstanceOf(Error);
      expect(err.name).toBe(name);
    }
  });

  it('lists known names on DmnDecisionNotFoundError', () => {
    const err = new DmnDecisionNotFoundError('tier', ['score', 'risk']);
    expect(err.message).toMatch(/No DMN decision registered as "tier"/);
    expect(err.message).toMatch(/score, risk/);
    expect(err.knownNames).toEqual(['score', 'risk']);
  });

  it('says "(none)" when nothing is registered and appends a failure note', () => {
    const err = new DmnDecisionNotFoundError('tier', [], ' 1 source(s) failed to load: a.dmn.');
    expect(err.message).toMatch(/\(none\)/);
    expect(err.message).toMatch(/1 source\(s\) failed to load: a\.dmn\./);
  });

  it('names the method to use instead on DmnHitPolicyError', () => {
    const err = new DmnHitPolicyError('recs', 'COLLECT', 'evaluate', 'evaluateAll');
    expect(err.message).toMatch(/hit policy COLLECT/);
    expect(err.message).toMatch(/use evaluateAll\(\) instead/);
  });

  it('forwards `cause` on the wrapping errors', () => {
    const root = new Error('root');
    expect(new DmnSourceLoadError('a.dmn', 'nope', { cause: root }).cause).toBe(root);
    expect(new DmnEvaluationError('tier', { cause: root }).cause).toBe(root);
  });

  it('names the source and its decisions on DmnAmbiguousDecisionError', () => {
    const err = new DmnAmbiguousDecisionError('drg', ['bucket', 'label']);
    expect(err.message).toMatch(/holds 2 decisions \(bucket, label\) — pass \{ decisionId \}/);
  });

  it('lists what is available on DmnUnknownDecisionError', () => {
    const err = new DmnUnknownDecisionError('drg', 'nope', ['bucket', 'label']);
    expect(err.message).toMatch(/source "drg" has no decision "nope". Available: bucket, label\./);
  });
});
