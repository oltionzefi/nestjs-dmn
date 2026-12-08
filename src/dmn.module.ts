import { type DynamicModule, Module, type Provider } from '@nestjs/common';

import {
  DEFAULT_ADHOC_CACHE_SIZE,
  DEFAULT_AUTO_LOAD,
  DEFAULT_ON_LOAD_ERROR,
  DEFAULT_ON_NO_MATCH,
  DEFAULT_SUPPORTED_HIT_POLICIES,
  DMN_MODULE_OPTIONS,
  DMN_SOURCE_PROVIDER,
  defaultLabelToVariableName,
  defaultOutputCellParser,
} from './dmn.constants';
import type {
  DmnModuleAsyncOptions,
  DmnModuleOptions,
  DmnSourceProviderOptions,
  OutputCellParser,
  ResolvedDmnModuleOptions,
} from './interfaces';
import { DmnEvaluatorService, DmnParserService, DmnRegistryService, DmnService } from './services';

function resolveOutputCellParser(parser: DmnModuleOptions['outputCellParser']): OutputCellParser {
  if (typeof parser === 'function') {
    return parser;
  }
  if (parser === 'raw') {
    return (text: string) => text;
  }
  return defaultOutputCellParser;
}

function resolveOptions(options: DmnModuleOptions = {}): ResolvedDmnModuleOptions {
  return {
    supportedHitPolicies: new Set(options.supportedHitPolicies ?? DEFAULT_SUPPORTED_HIT_POLICIES),
    outputCellParser: resolveOutputCellParser(options.outputCellParser),
    labelToVariableName: options.labelToVariableName ?? defaultLabelToVariableName,
    decisions: options.decisions ?? [],
    autoLoad: options.autoLoad ?? DEFAULT_AUTO_LOAD,
    basePath: options.basePath ?? process.cwd(),
    onLoadError: options.onLoadError ?? DEFAULT_ON_LOAD_ERROR,
    adhocCacheSize: options.adhocCacheSize ?? DEFAULT_ADHOC_CACHE_SIZE,
    onNoMatch: options.onNoMatch ?? DEFAULT_ON_NO_MATCH,
  };
}

/**
 * Turns the `sourceProvider` option into providers. A `useClass` is registered
 * under its own token too, so tests can `overrideProvider(TheClass)`.
 */
function sourceProviderProviders(options?: DmnSourceProviderOptions): Provider[] {
  if (options === undefined) {
    return [];
  }
  if (options.useClass !== undefined) {
    return [options.useClass, { provide: DMN_SOURCE_PROVIDER, useExisting: options.useClass }];
  }
  if (options.useExisting !== undefined) {
    return [{ provide: DMN_SOURCE_PROVIDER, useExisting: options.useExisting }];
  }
  return [
    {
      provide: DMN_SOURCE_PROVIDER,
      useFactory: options.useFactory,
      inject: options.inject ?? [],
    },
  ];
}

@Module({})
export class DmnModule {
  static forRoot(options: DmnModuleOptions = {}): DynamicModule {
    return {
      module: DmnModule,
      global: options.isGlobal ?? false,
      imports: options.imports ?? [],
      providers: [
        { provide: DMN_MODULE_OPTIONS, useValue: resolveOptions(options) },
        ...sourceProviderProviders(options.sourceProvider),
        DmnParserService,
        DmnEvaluatorService,
        DmnRegistryService,
        DmnService,
      ],
      exports: [
        DmnService,
        DmnRegistryService,
        DmnParserService,
        DmnEvaluatorService,
        DMN_MODULE_OPTIONS,
      ],
    };
  }

  static forRootAsync(asyncOptions: DmnModuleAsyncOptions): DynamicModule {
    const optionsProvider: Provider = {
      provide: DMN_MODULE_OPTIONS,
      useFactory: async (...args: unknown[]): Promise<ResolvedDmnModuleOptions> => {
        const raw = await asyncOptions.useFactory(...args);
        return resolveOptions(raw);
      },
      inject: asyncOptions.inject ?? [],
    };
    return {
      module: DmnModule,
      global: asyncOptions.isGlobal ?? false,
      imports: asyncOptions.imports ?? [],
      providers: [
        optionsProvider,
        ...sourceProviderProviders(asyncOptions.sourceProvider),
        DmnParserService,
        DmnEvaluatorService,
        DmnRegistryService,
        DmnService,
      ],
      exports: [
        DmnService,
        DmnRegistryService,
        DmnParserService,
        DmnEvaluatorService,
        DMN_MODULE_OPTIONS,
      ],
    };
  }
}
