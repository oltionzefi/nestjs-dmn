import { ModuleMetadata } from '@nestjs/common';
import { DmnHitPolicy } from 'dmn-moddle';

import { DmnDecisionSource } from './dmn-decision-source.interface';
import {
  DmnDecisionsFactory,
  DmnModuleImports,
  DmnSourceProviderOptions,
} from './dmn-source-provider.interface';

export type OutputCellParser = (text: string) => unknown;

export type LabelToVariableName = (label: string) => string;

export type DmnLoadErrorPolicy = 'warn' | 'throw';

export type DmnNoMatchPolicy = 'empty' | 'null' | 'throw';

export interface DmnModuleOptions {
  /**
   * DMN hit policies the parser will accept. Anything outside this list throws
   * at parse time.
   *
   * Default: `['FIRST', 'UNIQUE', 'COLLECT', 'RULE ORDER']`.
   */
  supportedHitPolicies?: ReadonlyArray<DmnHitPolicy>;

  /**
   * How to decode output-entry text into a runtime value.
   *
   * - `'json'` (default): `JSON.parse` with a fall-through to the raw string.
   *   Lets numeric cells like `7.20` come back as `7.2`.
   * - `'raw'`: always return the raw cell text.
   * - A function: full custom decoding.
   */
  outputCellParser?: 'json' | 'raw' | OutputCellParser;

  /**
   * Maps a DMN input label to the variable name used to look the value up in
   * the evaluation context. Default lowercases the first char and strips
   * whitespace (`"Monate seit Firmengründung"` → `"monateSeitFirmengründung"`).
   */
  labelToVariableName?: LabelToVariableName;

  /**
   * Sources registered at bootstrap. Either a literal list, or a function
   * resolved once at load time — use the function form when the list itself
   * has to be computed. Default: `[]`.
   */
  decisions?: DmnDecisionSource[] | DmnDecisionsFactory;

  /**
   * A provider that fetches sources from outside the module — a database,
   * object storage, an API. Its `load()` runs at bootstrap, after `decisions`.
   * Consumed by the module itself, not part of the resolved options.
   */
  sourceProvider?: DmnSourceProviderOptions;

  /**
   * Modules whose exports `sourceProvider` needs. Consumed by the module
   * itself, not part of the resolved options.
   */
  imports?: DmnModuleImports;

  /**
   * Whether to register `decisions` and `sourceProvider` at `OnModuleInit`.
   * Default: `true`. Set `false` to take registration over entirely — nothing
   * loads at boot and you drive it yourself through `register()` /
   * `registerFile()`, or by calling
   * `DmnRegistryService.loadConfiguredSources()` when you are ready.
   */
  autoLoad?: boolean;

  /** Base directory for relative `path` sources. Default: `process.cwd()`. */
  basePath?: string;

  /**
   * What a failing source does at bootstrap.
   *
   * - `'warn'` (default): log the failure and keep booting; evaluating that
   *   decision throws the recorded `DmnSourceLoadError`.
   * - `'throw'`: abort application startup.
   */
  onLoadError?: DmnLoadErrorPolicy;

  /**
   * How many ad-hoc `evaluateXml` parses to memoise, keyed by XML string.
   * Default: 100. `0` disables the cache.
   */
  adhocCacheSize?: number;

  /**
   * What a single-hit table returns when no rule matches.
   *
   * - `'empty'` (default): an object with every output `undefined`.
   * - `'null'`: `null` — widens the `evaluate()` return to `T | null`.
   * - `'throw'`: a `DmnNoMatchError`.
   */
  onNoMatch?: DmnNoMatchPolicy;

  /** Register the module globally so it need only be imported once. Default: `false`. */
  isGlobal?: boolean;
}

/** Resolved options with every field populated. Used internally by the services. */
export interface ResolvedDmnModuleOptions {
  supportedHitPolicies: ReadonlySet<DmnHitPolicy>;
  outputCellParser: OutputCellParser;
  labelToVariableName: LabelToVariableName;
  decisions: DmnDecisionSource[] | DmnDecisionsFactory;
  autoLoad: boolean;
  basePath: string;
  onLoadError: DmnLoadErrorPolicy;
  adhocCacheSize: number;
  onNoMatch: DmnNoMatchPolicy;
}

export interface DmnModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
  /** Nest needs this synchronously, so it cannot come from `useFactory`. */
  isGlobal?: boolean;

  /** As {@link DmnModuleOptions.sourceProvider}; needed synchronously. */
  sourceProvider?: DmnSourceProviderOptions;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  useFactory: (...args: any[]) => Promise<DmnModuleOptions> | DmnModuleOptions;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  inject?: any[];
}
