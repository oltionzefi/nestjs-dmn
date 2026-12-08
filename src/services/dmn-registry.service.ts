import { Inject, Injectable, Logger, type OnModuleInit, Optional } from '@nestjs/common';

import { DMN_MODULE_OPTIONS, DMN_SOURCE_PROVIDER } from '../dmn.constants';
import { DmnDecisionNotFoundError, DmnDuplicateSourceError, DmnSourceLoadError } from '../errors';
import type {
  DmnDecisionSource,
  DmnSourceProvider,
  ParsedDecisions,
  ResolvedDmnModuleOptions,
} from '../interfaces';
import { loadSourceXml, sourceLabel } from '../loaders/load-source';
import { DmnParserService } from './dmn-parser.service';

/** One registered source, addressed by its name. */
export interface RegistryEntry {
  /** The name this source is addressed by. */
  readonly name: string;
  /** Every decision the source holds — a DRG decision needs its siblings. */
  readonly decisions: ParsedDecisions;
  /**
   * Which decision `evaluate(name, input)` runs without an explicit
   * `{ decisionId }`. Undefined when the source holds several and declared none.
   */
  readonly entryDecisionId?: string;
  /** `'dmn/tier.dmn'` | `'inline:risk'` — for error messages. */
  readonly sourceLabel: string;
}

@Injectable()
export class DmnRegistryService implements OnModuleInit {
  protected readonly logger = new Logger(DmnRegistryService.name);
  protected readonly index = new Map<string, RegistryEntry>();
  protected readonly failed = new Map<string, DmnSourceLoadError>();

  constructor(
    @Inject(DMN_MODULE_OPTIONS)
    protected readonly options: ResolvedDmnModuleOptions,
    protected readonly parser: DmnParserService,
    @Optional()
    @Inject(DMN_SOURCE_PROVIDER)
    protected readonly sourceProvider?: DmnSourceProvider,
  ) {}

  /**
   * Eagerly loads every configured source. A failure is logged and recorded
   * rather than fatal, unless `onLoadError: 'throw'` is set.
   */
  async onModuleInit(): Promise<void> {
    if (!this.options.autoLoad) {
      return;
    }
    await this.loadConfiguredSources();
  }

  /**
   * Registers everything the module was configured with: `decisions` (resolving
   * it first if it is a factory), then whatever `sourceProvider.load()` returns.
   *
   * Runs automatically at bootstrap unless `autoLoad: false`, in which case call
   * it yourself once whatever it depends on is ready.
   */
  async loadConfiguredSources(): Promise<void> {
    for (const source of await this.collectSources()) {
      try {
        await this.addSource(source);
      } catch (err: unknown) {
        const error = this.toLoadError(source, err);
        if (this.options.onLoadError === 'throw') {
          throw error;
        }
        this.logger.error(error.message);
        this.failed.set(source.name, error);
      }
    }
  }

  /**
   * Statically declared sources first, then provider-supplied ones, so a
   * `decisions` entry wins a name clash against the external store.
   */
  protected async collectSources(): Promise<DmnDecisionSource[]> {
    return [...(await this.resolveDeclaredSources()), ...(await this.resolveProvidedSources())];
  }

  protected async resolveDeclaredSources(): Promise<DmnDecisionSource[]> {
    const declared = this.options.decisions;
    if (typeof declared !== 'function') {
      return declared;
    }
    return this.guardBulkLoad('decisions factory', () => declared());
  }

  protected async resolveProvidedSources(): Promise<DmnDecisionSource[]> {
    const provider = this.sourceProvider;
    if (provider === undefined) {
      return [];
    }
    const label = `sourceProvider (${provider.constructor?.name ?? 'anonymous'})`;
    return this.guardBulkLoad(label, () => provider.load());
  }

  /**
   * A factory or provider failing is not a per-source failure — there is no
   * source to park in `failed` — so it either aborts startup or degrades to an
   * empty list, per `onLoadError`.
   */
  protected async guardBulkLoad(
    label: string,
    load: () => DmnDecisionSource[] | Promise<DmnDecisionSource[]>,
  ): Promise<DmnDecisionSource[]> {
    try {
      return await load();
    } catch (err: unknown) {
      const reason = err instanceof Error ? err.message : String(err);
      const error = new DmnSourceLoadError(label, reason, { cause: err });
      if (this.options.onLoadError === 'throw') {
        throw error;
      }
      this.logger.error(error.message);
      return [];
    }
  }

  /** Loads, parses and registers a source under its name. Atomic on failure. */
  async addSource(source: DmnDecisionSource): Promise<void> {
    const label = sourceLabel(source);

    const existing = this.index.get(source.name);
    if (existing !== undefined) {
      throw new DmnDuplicateSourceError(source.name, existing.sourceLabel, label);
    }

    const xml = await loadSourceXml(source, this.options.basePath);

    let decisions: ParsedDecisions;
    try {
      decisions = await this.parser.parseDmnXml(xml);
    } catch (err: unknown) {
      throw new DmnSourceLoadError(label, 'could not parse DMN XML', { cause: err });
    }

    const ids = Object.keys(decisions);
    if (ids.length === 0) {
      throw new DmnSourceLoadError(label, 'no decisions found in source');
    }

    this.index.set(source.name, {
      name: source.name,
      decisions,
      entryDecisionId: this.resolveEntryDecision(source, ids, label),
      sourceLabel: label,
    });
    this.failed.delete(source.name);
  }

  resolve(name: string): RegistryEntry {
    const entry = this.index.get(name);
    if (entry !== undefined) {
      return entry;
    }
    const failure = this.failed.get(name);
    if (failure !== undefined) {
      throw failure;
    }
    throw new DmnDecisionNotFoundError(name, this.names(), this.failureNote());
  }

  has(name: string): boolean {
    return this.index.has(name);
  }

  /** Every registered source name, sorted. */
  names(): string[] {
    return [...this.index.keys()].sort();
  }

  /** Removes a source by name. */
  unregister(name: string): boolean {
    const removed = this.index.delete(name);
    return this.failed.delete(name) || removed;
  }

  /**
   * The decision `evaluate(name, …)` runs by default: the declared one, or the
   * only one. A multi-decision source without a declared entry gets
   * `undefined` — callers must then pass `{ decisionId }`.
   */
  protected resolveEntryDecision(
    source: DmnDecisionSource,
    ids: string[],
    label: string,
  ): string | undefined {
    if (source.decisionId === undefined) {
      return ids.length === 1 ? ids[0] : undefined;
    }
    if (!ids.includes(source.decisionId)) {
      throw new DmnSourceLoadError(
        label,
        `decisionId "${source.decisionId}" not found; source has ${ids.join(', ')}`,
      );
    }
    return source.decisionId;
  }

  protected toLoadError(source: DmnDecisionSource, err: unknown): DmnSourceLoadError {
    if (err instanceof DmnSourceLoadError) {
      return err;
    }
    const reason = err instanceof Error ? err.message : String(err);
    return new DmnSourceLoadError(sourceLabel(source), reason, { cause: err });
  }

  protected failureNote(): string {
    if (this.failed.size === 0) {
      return '';
    }
    return ` ${this.failed.size} source(s) failed to load: ${[...this.failed.keys()].join(', ')}.`;
  }
}
