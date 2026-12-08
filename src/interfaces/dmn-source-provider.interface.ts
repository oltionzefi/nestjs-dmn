import type { FactoryProvider, InjectionToken, ModuleMetadata, Type } from '@nestjs/common';

import type { DmnDecisionSource } from './dmn-decision-source.interface';

/**
 * Supplies DMN sources from somewhere the module cannot reach on its own — a
 * database, object storage, a config service. Implement it as an ordinary
 * injectable so it gets constructor DI, then register it on the module:
 *
 * ```ts
 * DmnModule.forRoot({
 *   imports: [DbModule],
 *   sourceProvider: { useClass: DbRuleProvider },
 * });
 * ```
 *
 * `load()` runs once at bootstrap, after any statically declared `decisions`.
 */
export interface DmnSourceProvider {
  load(): DmnDecisionSource[] | Promise<DmnDecisionSource[]>;
}

/** A `decisions` value computed at bootstrap rather than declared up front. */
export type DmnDecisionsFactory = () => DmnDecisionSource[] | Promise<DmnDecisionSource[]>;

/** How to construct the module's {@link DmnSourceProvider}. */
export type DmnSourceProviderOptions =
  | { useClass: Type<DmnSourceProvider>; useExisting?: never; useFactory?: never }
  | { useExisting: InjectionToken; useClass?: never; useFactory?: never }
  | {
      useFactory: FactoryProvider<DmnSourceProvider>['useFactory'];
      inject?: FactoryProvider['inject'];
      useClass?: never;
      useExisting?: never;
    };

/** Modules whose exports the `sourceProvider` needs in order to be constructed. */
export type DmnModuleImports = ModuleMetadata['imports'];
