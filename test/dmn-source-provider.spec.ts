import { Injectable, Logger, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import {
  type DmnDecisionSource,
  DmnModule,
  type DmnModuleOptions,
  DmnRegistryService,
  DmnService,
  DmnSourceLoadError,
  type DmnSourceProvider,
} from '../src';
import { COLLECT_DMN, UNIQUE_DMN } from './fixtures';

@Injectable()
class FakeRuleRepository {
  findActive(): Promise<Array<{ name: string; xml: string }>> {
    return Promise.resolve([
      { name: 'db-scoring', xml: UNIQUE_DMN },
      { name: 'db-recs', xml: COLLECT_DMN },
    ]);
  }
}

@Injectable()
class DbRuleProvider implements DmnSourceProvider {
  constructor(private readonly db: FakeRuleRepository) {}

  async load(): Promise<DmnDecisionSource[]> {
    const rules = await this.db.findActive();
    return rules.map((rule) => ({ name: rule.name, xml: rule.xml }));
  }
}

@Injectable()
class ExplodingProvider implements DmnSourceProvider {
  load(): Promise<DmnDecisionSource[]> {
    return Promise.reject(new Error('database is down'));
  }
}

@Module({ providers: [FakeRuleRepository], exports: [FakeRuleRepository] })
class FakeDbModule {}

async function build(options: DmnModuleOptions = {}): Promise<DmnService> {
  const moduleRef = await Test.createTestingModule({
    imports: [DmnModule.forRoot(options)],
  }).compile();
  await moduleRef.init();
  return moduleRef.get(DmnService);
}

describe('decisions as an async factory', () => {
  it('resolves a factory at bootstrap', async () => {
    const dmn = await build({
      decisions: async (): Promise<DmnDecisionSource[]> => [
        { name: 'from-factory', xml: UNIQUE_DMN },
      ],
    });
    expect(dmn.names()).toEqual(['from-factory']);
    await expect(dmn.evaluate('from-factory', { score: 90 })).resolves.toEqual({ tier: 'high' });
  });

  it('accepts a synchronous factory', async () => {
    const dmn = await build({
      decisions: (): DmnDecisionSource[] => [{ name: 'sync', xml: UNIQUE_DMN }],
    });
    expect(dmn.names()).toEqual(['sync']);
  });

  it('still accepts a plain array', async () => {
    const dmn = await build({ decisions: [{ name: 'static', xml: UNIQUE_DMN }] });
    expect(dmn.names()).toEqual(['static']);
  });

  it('warns and keeps booting when the factory itself throws', async () => {
    const spy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const dmn = await build({
      decisions: (): DmnDecisionSource[] => {
        throw new Error('config unavailable');
      },
    });
    expect(spy).toHaveBeenCalledWith(expect.stringMatching(/config unavailable/));
    expect(dmn.names()).toEqual([]);
    spy.mockRestore();
  });

  it('aborts startup when the factory throws under onLoadError: throw', async () => {
    await expect(
      build({
        onLoadError: 'throw',
        decisions: (): DmnDecisionSource[] => {
          throw new Error('config unavailable');
        },
      }),
    ).rejects.toBeInstanceOf(DmnSourceLoadError);
  });
});

describe('sourceProvider', () => {
  it('loads sources from an injectable provider class', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        DmnModule.forRoot({
          imports: [FakeDbModule],
          sourceProvider: { useClass: DbRuleProvider },
        }),
      ],
    }).compile();
    await moduleRef.init();
    const dmn = moduleRef.get(DmnService);
    expect(dmn.names()).toEqual(['db-recs', 'db-scoring']);
    await expect(dmn.evaluate('db-scoring', { score: 90 })).resolves.toEqual({ tier: 'high' });
  });

  it('works through forRootAsync', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        DmnModule.forRootAsync({
          imports: [FakeDbModule],
          sourceProvider: { useClass: DbRuleProvider },
          useFactory: (): DmnModuleOptions => ({}),
        }),
      ],
    }).compile();
    await moduleRef.init();
    expect(moduleRef.get(DmnService).names()).toEqual(['db-recs', 'db-scoring']);
  });

  it('supports a useFactory provider', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        DmnModule.forRoot({
          sourceProvider: {
            useFactory: (): DmnSourceProvider => ({
              load: (): DmnDecisionSource[] => [{ name: 'factory-made', xml: UNIQUE_DMN }],
            }),
          },
        }),
      ],
    }).compile();
    await moduleRef.init();
    expect(moduleRef.get(DmnService).names()).toEqual(['factory-made']);
  });

  it('appends provider sources after statically declared ones', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        DmnModule.forRoot({
          imports: [FakeDbModule],
          decisions: [{ name: 'static', xml: UNIQUE_DMN }],
          sourceProvider: { useClass: DbRuleProvider },
        }),
      ],
    }).compile();
    await moduleRef.init();
    expect(moduleRef.get(DmnService).names()).toEqual(['db-recs', 'db-scoring', 'static']);
  });

  it('warns and keeps booting when the provider throws', async () => {
    const spy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const moduleRef = await Test.createTestingModule({
      imports: [
        DmnModule.forRoot({
          decisions: [{ name: 'static', xml: UNIQUE_DMN }],
          sourceProvider: { useClass: ExplodingProvider },
        }),
      ],
    }).compile();
    await moduleRef.init();
    expect(spy).toHaveBeenCalledWith(expect.stringMatching(/database is down/));
    // the statically declared source still registered
    expect(moduleRef.get(DmnService).names()).toEqual(['static']);
    spy.mockRestore();
  });

  it('aborts startup when the provider throws under onLoadError: throw', async () => {
    const moduleRef = Test.createTestingModule({
      imports: [
        DmnModule.forRoot({
          onLoadError: 'throw',
          sourceProvider: { useClass: ExplodingProvider },
        }),
      ],
    });
    await expect(moduleRef.compile().then((m) => m.init())).rejects.toBeInstanceOf(
      DmnSourceLoadError,
    );
  });

  it('is overridable in tests with the standard Nest override', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        DmnModule.forRoot({
          imports: [FakeDbModule],
          sourceProvider: { useClass: DbRuleProvider },
        }),
      ],
    })
      .overrideProvider(DbRuleProvider)
      .useValue({
        load: (): DmnDecisionSource[] => [{ name: 'stubbed', xml: UNIQUE_DMN }],
      })
      .compile();
    await moduleRef.init();
    expect(moduleRef.get(DmnService).names()).toEqual(['stubbed']);
  });
});

describe('autoLoad', () => {
  it('defaults to true', async () => {
    const dmn = await build({ decisions: [{ name: 'static', xml: UNIQUE_DMN }] });
    expect(dmn.names()).toEqual(['static']);
  });

  it('registers nothing at bootstrap when false', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        DmnModule.forRoot({
          autoLoad: false,
          imports: [FakeDbModule],
          decisions: [{ name: 'static', xml: UNIQUE_DMN }],
          sourceProvider: { useClass: DbRuleProvider },
        }),
      ],
    }).compile();
    await moduleRef.init();
    expect(moduleRef.get(DmnService).names()).toEqual([]);
  });

  it('leaves the caller free to register by hand', async () => {
    const dmn = await build({ autoLoad: false, decisions: [{ name: 'static', xml: UNIQUE_DMN }] });
    await dmn.register('mine', UNIQUE_DMN);
    expect(dmn.names()).toEqual(['mine']);
  });

  it('lets a caller run the configured sources later, via the registry', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        DmnModule.forRoot({
          autoLoad: false,
          imports: [FakeDbModule],
          sourceProvider: { useClass: DbRuleProvider },
        }),
      ],
    }).compile();
    await moduleRef.init();
    const registry = moduleRef.get(DmnRegistryService);
    expect(registry.names()).toEqual([]);
    await registry.loadConfiguredSources();
    expect(registry.names()).toEqual(['db-recs', 'db-scoring']);
  });
});
