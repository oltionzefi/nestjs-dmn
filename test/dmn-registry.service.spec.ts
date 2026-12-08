import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import {
  DmnDuplicateSourceError,
  DmnModule,
  type DmnModuleOptions,
  DmnRegistryService,
  DmnSourceLoadError,
} from '../src';
import { COLLECT_DMN, NO_DECISION_DMN, TWO_DECISION_DMN, UNIQUE_DMN } from './fixtures';

async function buildRegistry(options: DmnModuleOptions = {}): Promise<DmnRegistryService> {
  const moduleRef = await Test.createTestingModule({
    imports: [DmnModule.forRoot(options)],
  }).compile();
  await moduleRef.init();
  return moduleRef.get(DmnRegistryService);
}

describe('DmnRegistryService', () => {
  describe('addSource', () => {
    it('registers a source under its name, and only its name', async () => {
      const registry = await buildRegistry();
      await registry.addSource({ name: 'scoring', xml: UNIQUE_DMN });
      expect(registry.names()).toEqual(['scoring']);
      expect(registry.has('scoring')).toBe(true);
      // the <decision id> inside is NOT a top-level key
      expect(registry.has('bucket')).toBe(false);
    });

    it('keeps the whole decision map on the entry', async () => {
      const registry = await buildRegistry();
      await registry.addSource({ name: 'drg', xml: TWO_DECISION_DMN });
      expect(Object.keys(registry.resolve('drg').decisions).sort()).toEqual(['bucket', 'label']);
    });

    it('records a single-decision source entry point', async () => {
      const registry = await buildRegistry();
      await registry.addSource({ name: 'scoring', xml: UNIQUE_DMN });
      expect(registry.resolve('scoring').entryDecisionId).toBe('bucket');
    });

    it('records an explicit entry point for a multi-decision source', async () => {
      const registry = await buildRegistry();
      await registry.addSource({ name: 'drg', xml: TWO_DECISION_DMN, decisionId: 'label' });
      expect(registry.resolve('drg').entryDecisionId).toBe('label');
    });

    it('leaves the entry point unset when a multi-decision source declares none', async () => {
      const registry = await buildRegistry();
      await registry.addSource({ name: 'drg', xml: TWO_DECISION_DMN });
      expect(registry.resolve('drg').entryDecisionId).toBeUndefined();
    });

    it('lets two different files share a decision id', async () => {
      const registry = await buildRegistry();
      await registry.addSource({ name: 'a', xml: UNIQUE_DMN });
      // TWO_DECISION_DMN also contains <decision id="bucket">
      await expect(
        registry.addSource({ name: 'b', xml: TWO_DECISION_DMN }),
      ).resolves.toBeUndefined();
      expect(registry.names()).toEqual(['a', 'b']);
    });

    it('rejects a duplicate source name', async () => {
      const registry = await buildRegistry();
      await registry.addSource({ name: 'scoring', xml: UNIQUE_DMN });
      await expect(
        registry.addSource({ name: 'scoring', xml: COLLECT_DMN }),
      ).rejects.toBeInstanceOf(DmnDuplicateSourceError);
    });

    it('rejects an entry decisionId the source does not contain', async () => {
      const registry = await buildRegistry();
      await expect(
        registry.addSource({ name: 'drg', xml: TWO_DECISION_DMN, decisionId: 'nope' }),
      ).rejects.toThrow(/decisionId "nope" not found; source has bucket, label/);
    });

    it('rejects a source with no decisions', async () => {
      const registry = await buildRegistry();
      await expect(registry.addSource({ name: 'empty', xml: NO_DECISION_DMN })).rejects.toThrow(
        /no decisions found in source/,
      );
    });

    it('wraps a parse failure in DmnSourceLoadError with the original as cause', async () => {
      const registry = await buildRegistry();
      expect.assertions(2);
      try {
        await registry.addSource({ name: 'broken', xml: '<not-dmn' });
      } catch (err) {
        expect(err).toBeInstanceOf(DmnSourceLoadError);
        expect((err as DmnSourceLoadError).cause).toBeDefined();
      }
    });

    it('is atomic — a rejected source registers nothing', async () => {
      const registry = await buildRegistry();
      await registry.addSource({ name: 'a', xml: UNIQUE_DMN });
      await expect(
        registry.addSource({ name: 'b', xml: TWO_DECISION_DMN, decisionId: 'nope' }),
      ).rejects.toThrow();
      expect(registry.names()).toEqual(['a']);
    });
  });

  describe('resolve / has / names / unregister', () => {
    it('throws DmnDecisionNotFoundError listing known names', async () => {
      const registry = await buildRegistry();
      await registry.addSource({ name: 'scoring', xml: UNIQUE_DMN });
      expect(() => registry.resolve('nope')).toThrow(/No DMN decision registered as "nope"/);
      expect(() => registry.resolve('nope')).toThrow(/Known: scoring\./);
    });

    it('lists names sorted', async () => {
      const registry = await buildRegistry();
      await registry.addSource({ name: 'zeta', xml: UNIQUE_DMN });
      await registry.addSource({ name: 'alpha', xml: COLLECT_DMN });
      expect(registry.names()).toEqual(['alpha', 'zeta']);
    });

    it('unregisters by name', async () => {
      const registry = await buildRegistry();
      await registry.addSource({ name: 'scoring', xml: UNIQUE_DMN });
      expect(registry.unregister('scoring')).toBe(true);
      expect(registry.names()).toEqual([]);
    });

    it('returns false when unregistering an unknown name', async () => {
      const registry = await buildRegistry();
      expect(registry.unregister('nope')).toBe(false);
    });

    it('frees the name so it can be registered again', async () => {
      const registry = await buildRegistry();
      await registry.addSource({ name: 'scoring', xml: UNIQUE_DMN });
      registry.unregister('scoring');
      await expect(
        registry.addSource({ name: 'scoring', xml: COLLECT_DMN }),
      ).resolves.toBeUndefined();
    });
  });
});

describe('DmnRegistryService bootstrap', () => {
  it('loads configured sources at module init', async () => {
    const registry = await buildRegistry({ decisions: [{ name: 'scoring', xml: UNIQUE_DMN }] });
    expect(registry.names()).toEqual(['scoring']);
  });

  it('loads a file source relative to basePath', async () => {
    const registry = await buildRegistry({
      basePath: __dirname,
      decisions: [{ name: 'tier', path: 'dmn/tier.dmn' }],
    });
    expect(registry.names()).toEqual(['tier']);
  });

  it('warns and keeps booting when a source fails', async () => {
    const spy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const registry = await buildRegistry({
      decisions: [
        { name: 'broken', xml: '<not-dmn' },
        { name: 'scoring', xml: UNIQUE_DMN },
      ],
    });
    expect(spy).toHaveBeenCalledWith(expect.stringMatching(/Failed to load DMN source/));
    expect(registry.names()).toEqual(['scoring']);
    spy.mockRestore();
  });

  it('rethrows the recorded error when a failed source is evaluated by name', async () => {
    const spy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const registry = await buildRegistry({ decisions: [{ name: 'broken', xml: '<not-dmn' }] });
    expect(() => registry.resolve('broken')).toThrow(DmnSourceLoadError);
    spy.mockRestore();
  });

  it('mentions failed sources in the not-found message', async () => {
    const spy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const registry = await buildRegistry({ decisions: [{ name: 'broken', xml: '<not-dmn' }] });
    expect(() => registry.resolve('anything')).toThrow(/1 source\(s\) failed to load: broken\./);
    spy.mockRestore();
  });

  it('aborts startup when onLoadError is "throw"', async () => {
    await expect(
      buildRegistry({ onLoadError: 'throw', decisions: [{ name: 'broken', xml: '<not-dmn' }] }),
    ).rejects.toBeInstanceOf(DmnSourceLoadError);
  });
});
