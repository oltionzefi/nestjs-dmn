import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Test } from '@nestjs/testing';

import {
  DmnAmbiguousDecisionError,
  DmnEvaluationError,
  DmnHitPolicyError,
  DmnModule,
  type DmnModuleOptions,
  DmnNoMatchError,
  DmnParserService,
  DmnService,
  DmnUnknownDecisionError,
  type EvaluationContext,
} from '../src';
import { BROKEN_FEEL_DMN, COLLECT_DMN, GAPPED_DMN, TWO_DECISION_DMN, UNIQUE_DMN } from './fixtures';

interface Tier {
  tier: string;
}

// Declared as an `interface` on purpose: TypeScript gives implicit index
// signatures to type aliases but not to interfaces, so this is the shape that
// fails to compile against a bare `{ [key: string]: unknown }` parameter.
interface TierInput {
  monthlyMinutes: number;
  country: string;
}

interface TierResult {
  plan: 'power' | 'standard' | 'trial';
  discount: number;
}

async function buildService(options: DmnModuleOptions = {}): Promise<DmnService> {
  const moduleRef = await Test.createTestingModule({
    imports: [DmnModule.forRoot(options)],
  }).compile();
  await moduleRef.init();
  return moduleRef.get(DmnService);
}

describe('DmnService.evaluate', () => {
  it('evaluates a registered single-hit decision by id', async () => {
    const dmn = await buildService({ decisions: [{ name: 'bucket', xml: UNIQUE_DMN }] });
    await expect(dmn.evaluate<Tier>('bucket', { score: 90 })).resolves.toEqual({ tier: 'high' });
  });

  it('evaluates a registered decision by alias', async () => {
    const dmn = await buildService({ decisions: [{ name: 'scoring', xml: UNIQUE_DMN }] });
    await expect(dmn.evaluate<Tier>('scoring', { score: 20 })).resolves.toEqual({ tier: 'low' });
  });

  it('evaluates a file-backed decision', async () => {
    const dmn = await buildService({
      basePath: __dirname,
      decisions: [{ name: 'tier', path: 'dmn/tier.dmn' }],
    });
    await expect(
      dmn.evaluate<{ plan: string; discount: number }>('tier', {
        monthlyMinutes: 2400,
        country: 'DE',
      }),
    ).resolves.toEqual({ plan: 'power', discount: 0.2 });
  });

  it('does not mutate the caller input', async () => {
    const dmn = await buildService({ decisions: [{ name: 'bucket', xml: UNIQUE_DMN }] });
    const input = { score: 90 };
    await dmn.evaluate('bucket', input);
    expect(input).toEqual({ score: 90 });
  });

  it('throws DmnHitPolicyError when the table is COLLECT', async () => {
    const dmn = await buildService({ decisions: [{ name: 'recs', xml: COLLECT_DMN }] });
    await expect(dmn.evaluate('recs', { years: 12 })).rejects.toBeInstanceOf(DmnHitPolicyError);
    await expect(dmn.evaluate('recs', { years: 12 })).rejects.toThrow(
      /use evaluateAll\(\) instead/,
    );
  });

  it('throws DmnDecisionNotFoundError for an unknown name', async () => {
    const dmn = await buildService();
    await expect(dmn.evaluate('nope', {})).rejects.toThrow(/No DMN decision registered as "nope"/);
  });

  it('wraps an evaluation failure in DmnEvaluationError with the original as cause', async () => {
    const dmn = await buildService({ decisions: [{ name: 'broken', xml: BROKEN_FEEL_DMN }] });
    expect.assertions(2);
    try {
      await dmn.evaluate('broken', { x: 1 });
    } catch (err) {
      expect(err).toBeInstanceOf(DmnEvaluationError);
      expect((err as DmnEvaluationError).cause).toBeDefined();
    }
  });
});

describe('DmnService.evaluateAll', () => {
  it('returns an array for a COLLECT table', async () => {
    const dmn = await buildService({ decisions: [{ name: 'recs', xml: COLLECT_DMN }] });
    const result = await dmn.evaluateAll('recs', { years: 12 });
    expect(Array.isArray(result)).toBe(true);
  });

  it('throws DmnHitPolicyError when the table is single-hit', async () => {
    const dmn = await buildService({ decisions: [{ name: 'bucket', xml: UNIQUE_DMN }] });
    await expect(dmn.evaluateAll('bucket', { score: 90 })).rejects.toThrow(
      /use evaluate\(\) instead/,
    );
  });
});

describe('DmnService onNoMatch', () => {
  // GAPPED_DMN matches only [0..10]; 50 falls in the gap and matches no rule.
  const miss = { score: 50 };
  const hit = { score: 5 };

  it("defaults to 'empty' — an object with undefined outputs", async () => {
    const dmn = await buildService({ decisions: [{ name: 'gapped', xml: GAPPED_DMN }] });
    const result = await dmn.evaluate<{ grade: string }>('gapped', miss);
    expect(result).toEqual({ grade: undefined });
  });

  it("returns null when onNoMatch is 'null'", async () => {
    const dmn = await buildService({
      onNoMatch: 'null',
      decisions: [{ name: 'gapped', xml: GAPPED_DMN }],
    });
    await expect(dmn.evaluate('gapped', miss)).resolves.toBeNull();
  });

  it("throws DmnNoMatchError when onNoMatch is 'throw'", async () => {
    const dmn = await buildService({
      onNoMatch: 'throw',
      decisions: [{ name: 'gapped', xml: GAPPED_DMN }],
    });
    await expect(dmn.evaluate('gapped', miss)).rejects.toBeInstanceOf(DmnNoMatchError);
  });

  it("does not treat a real match as a no-match under 'throw'", async () => {
    const dmn = await buildService({
      onNoMatch: 'throw',
      decisions: [{ name: 'gapped', xml: GAPPED_DMN }],
    });
    await expect(dmn.evaluate<{ grade: string }>('gapped', hit)).resolves.toEqual({
      grade: 'pass',
    });
  });
});

describe('DmnService ad-hoc XML', () => {
  it('evaluates unregistered XML', async () => {
    const dmn = await buildService();
    await expect(dmn.evaluateXml<Tier>(UNIQUE_DMN, { score: 90 })).resolves.toEqual({
      tier: 'high',
    });
  });

  it('evaluateXmlAll returns an array for COLLECT', async () => {
    const dmn = await buildService();
    const result = await dmn.evaluateXmlAll(COLLECT_DMN, { years: 12 });
    expect(Array.isArray(result)).toBe(true);
  });

  it('applies the hit-policy guard to ad-hoc XML too', async () => {
    const dmn = await buildService();
    await expect(dmn.evaluateXml(COLLECT_DMN, { years: 12 })).rejects.toBeInstanceOf(
      DmnHitPolicyError,
    );
  });

  it('parses the same XML only once', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [DmnModule.forRoot()],
    }).compile();
    await moduleRef.init();
    const dmn = moduleRef.get(DmnService);
    const parser = moduleRef.get(DmnParserService);
    const spy = jest.spyOn(parser, 'parseDmnXml');

    await dmn.evaluateXml(UNIQUE_DMN, { score: 90 });
    await dmn.evaluateXml(UNIQUE_DMN, { score: 20 });

    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('re-parses every call when adhocCacheSize is 0', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [DmnModule.forRoot({ adhocCacheSize: 0 })],
    }).compile();
    await moduleRef.init();
    const dmn = moduleRef.get(DmnService);
    const spy = jest.spyOn(moduleRef.get(DmnParserService), 'parseDmnXml');

    await dmn.evaluateXml(UNIQUE_DMN, { score: 90 });
    await dmn.evaluateXml(UNIQUE_DMN, { score: 20 });

    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('requires an explicit decisionId for multi-decision XML', async () => {
    const dmn = await buildService();
    await expect(dmn.evaluateXml(TWO_DECISION_DMN, { score: 90 })).rejects.toThrow(
      /holds 2 decisions \(bucket, label\) — pass \{ decisionId \}/,
    );
  });

  it('honours an explicit decisionId', async () => {
    const dmn = await buildService();
    await expect(
      dmn.evaluateXml<{ badge: string }>(TWO_DECISION_DMN, { score: 95 }, { decisionId: 'label' }),
    ).resolves.toEqual({ badge: 'star' });
  });

  it('rejects a decisionId the XML does not contain', async () => {
    const dmn = await buildService();
    await expect(
      dmn.evaluateXml(UNIQUE_DMN, { score: 90 }, { decisionId: 'nope' }),
    ).rejects.toThrow(/has no decision "nope"/);
  });
});

describe('DmnService registry management', () => {
  it('registers inline XML at runtime and evaluates it', async () => {
    const dmn = await buildService();
    await dmn.register('scoring', UNIQUE_DMN);
    expect(dmn.has('scoring')).toBe(true);
    expect(dmn.has('bucket')).toBe(false);
    await expect(dmn.evaluate<Tier>('scoring', { score: 90 })).resolves.toEqual({ tier: 'high' });
  });

  it('registers a file at runtime', async () => {
    const dmn = await buildService({ basePath: __dirname });
    await dmn.registerFile('tier', 'dmn/tier.dmn');
    expect(dmn.names()).toEqual(['tier']);
  });

  it('registers a file under an alias', async () => {
    const dmn = await buildService({ basePath: __dirname });
    await dmn.registerFile('subscription', 'dmn/tier.dmn');
    expect(dmn.names()).toEqual(['subscription']);
  });

  it('unregisters a source by name', async () => {
    const dmn = await buildService();
    await dmn.register('scoring', UNIQUE_DMN);
    expect(dmn.unregister('scoring')).toBe(true);
    expect(dmn.names()).toEqual([]);
  });

  it('returns false when unregistering an unknown name', async () => {
    const dmn = await buildService();
    expect(dmn.unregister('nope')).toBe(false);
  });

  it('lists registered names sorted', async () => {
    const dmn = await buildService({ decisions: [{ name: 'scoring', xml: UNIQUE_DMN }] });
    expect(dmn.names()).toEqual(['scoring']);
  });
});

describe('DmnService.decision handle', () => {
  it('binds a decision to its input and output types', async () => {
    const dmn = await buildService({ decisions: [{ name: 'bucket', xml: UNIQUE_DMN }] });
    const bucket = dmn.decision<{ score: number }, Tier>('bucket');
    expect(bucket.name).toBe('bucket');
    await expect(bucket.evaluate({ score: 90 })).resolves.toEqual({ tier: 'high' });
  });

  it('resolves lazily, so a handle can be taken before registration', async () => {
    const dmn = await buildService();
    const handle = dmn.decision<{ score: number }, Tier>('scoring');
    await dmn.register('scoring', UNIQUE_DMN);
    await expect(handle.evaluate({ score: 20 })).resolves.toEqual({ tier: 'low' });
  });

  it('exposes evaluateAll on the handle', async () => {
    const dmn = await buildService({ decisions: [{ name: 'recs', xml: COLLECT_DMN }] });
    const recs = dmn.decision<{ years: number }, EvaluationContext>('recs');
    await expect(recs.evaluateAll({ years: 12 })).resolves.toEqual(expect.any(Array));
  });
});

describe('DmnService input typing', () => {
  const input: TierInput = { monthlyMinutes: 2400, country: 'DE' };

  it('accepts an interface-typed input that has no index signature', async () => {
    const dmn = await buildService({
      basePath: __dirname,
      decisions: [{ name: 'tier', path: 'dmn/tier.dmn' }],
    });
    await expect(dmn.evaluate<TierResult>('tier', input)).resolves.toEqual({
      plan: 'power',
      discount: 0.2,
    });
  });

  it('accepts an interface-typed input on evaluateXml', async () => {
    const dmn = await buildService();
    const xml = await readFile(join(__dirname, 'dmn', 'tier.dmn'), 'utf8');
    await expect(dmn.evaluateXml<TierResult>(xml, input)).resolves.toEqual({
      plan: 'power',
      discount: 0.2,
    });
  });

  it('binds an interface-typed input to a decision handle', async () => {
    const dmn = await buildService({
      basePath: __dirname,
      decisions: [{ name: 'tier', path: 'dmn/tier.dmn' }],
    });
    const tier = dmn.decision<TierInput, TierResult>('tier');
    await expect(tier.evaluate(input)).resolves.toEqual({ plan: 'power', discount: 0.2 });
  });
});

describe('DmnService multi-decision sources', () => {
  it('selects a decision inside a named source with { decisionId }', async () => {
    const dmn = await buildService({ decisions: [{ name: 'drg', xml: TWO_DECISION_DMN }] });
    await expect(
      dmn.evaluate<{ badge: string }>('drg', { score: 95 }, { decisionId: 'label' }),
    ).resolves.toEqual({ badge: 'star' });
    await expect(
      dmn.evaluate<Tier>('drg', { score: 95 }, { decisionId: 'bucket' }),
    ).resolves.toEqual({ tier: 'high' });
  });

  it('uses the declared entry decision when no decisionId is passed', async () => {
    const dmn = await buildService({
      decisions: [{ name: 'drg', xml: TWO_DECISION_DMN, decisionId: 'label' }],
    });
    await expect(dmn.evaluate<{ badge: string }>('drg', { score: 95 })).resolves.toEqual({
      badge: 'star',
    });
  });

  it('throws DmnAmbiguousDecisionError when the source has several and none is chosen', async () => {
    const dmn = await buildService({ decisions: [{ name: 'drg', xml: TWO_DECISION_DMN }] });
    await expect(dmn.evaluate('drg', { score: 95 })).rejects.toBeInstanceOf(
      DmnAmbiguousDecisionError,
    );
    await expect(dmn.evaluate('drg', { score: 95 })).rejects.toThrow(
      /holds 2 decisions \(bucket, label\) — pass \{ decisionId \}/,
    );
  });

  it('throws DmnUnknownDecisionError for a decisionId the source lacks', async () => {
    const dmn = await buildService({ decisions: [{ name: 'drg', xml: TWO_DECISION_DMN }] });
    await expect(dmn.evaluate('drg', { score: 95 }, { decisionId: 'nope' })).rejects.toBeInstanceOf(
      DmnUnknownDecisionError,
    );
    await expect(dmn.evaluate('drg', { score: 95 }, { decisionId: 'nope' })).rejects.toThrow(
      /source "drg" has no decision "nope". Available: bucket, label/,
    );
  });

  it('binds a decisionId into a decision handle', async () => {
    const dmn = await buildService({ decisions: [{ name: 'drg', xml: TWO_DECISION_DMN }] });
    const badge = dmn.decision<{ score: number }, { badge: string }>('drg', {
      decisionId: 'label',
    });
    await expect(badge.evaluate({ score: 95 })).resolves.toEqual({ badge: 'star' });
  });

  it('registers two files that share a decision id', async () => {
    const dmn = await buildService({
      decisions: [
        { name: 'a', xml: UNIQUE_DMN },
        { name: 'b', xml: TWO_DECISION_DMN, decisionId: 'bucket' },
      ],
    });
    expect(dmn.names()).toEqual(['a', 'b']);
    await expect(dmn.evaluate<Tier>('a', { score: 90 })).resolves.toEqual({ tier: 'high' });
    await expect(dmn.evaluate<Tier>('b', { score: 90 })).resolves.toEqual({ tier: 'high' });
  });
});
