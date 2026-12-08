import { Inject, Injectable } from '@nestjs/common';

import { DMN_MODULE_OPTIONS } from '../dmn.constants';
import {
  DmnAmbiguousDecisionError,
  DmnEvaluationError,
  DmnHitPolicyError,
  DmnNoMatchError,
  DmnSourceLoadError,
  DmnUnknownDecisionError,
} from '../errors';
import type {
  DmnDecisionHandle,
  DmnEvaluateOptions,
  DmnInput,
  EvaluationContext,
  EvaluationResult,
  ParsedDecisions,
  ResolvedDmnModuleOptions,
} from '../interfaces';
import { BoundedCache } from '../utils/bounded-cache';
import { resolvePath } from '../utils/resolve-path';
import { DmnEvaluatorService } from './dmn-evaluator.service';
import { DmnParserService } from './dmn-parser.service';
import { DmnRegistryService, type RegistryEntry } from './dmn-registry.service';

/**
 * The entry point for evaluating DMN decisions. Sources are registered under a
 * name; that name selects the file, and `{ decisionId }` picks a decision
 * inside it when the file holds more than one.
 */
@Injectable()
export class DmnService {
  protected readonly adhocCache: BoundedCache<string, ParsedDecisions>;

  constructor(
    @Inject(DMN_MODULE_OPTIONS)
    protected readonly options: ResolvedDmnModuleOptions,
    protected readonly registry: DmnRegistryService,
    protected readonly evaluator: DmnEvaluatorService,
    protected readonly parser: DmnParserService,
  ) {
    this.adhocCache = new BoundedCache(options.adhocCacheSize);
  }

  /** Evaluates a registered single-hit (`FIRST` / `UNIQUE`) decision. */
  async evaluate<T = EvaluationContext>(
    name: string,
    input: DmnInput,
    opts: DmnEvaluateOptions = {},
  ): Promise<T> {
    const entry = this.registry.resolve(name);
    const decisionId = this.pickDecision(entry, opts);
    return this.runSingle<T>(name, decisionId, entry.decisions, this.toContext(input));
  }

  /** Evaluates a registered aggregating (`COLLECT` / `RULE ORDER`) decision. */
  async evaluateAll<T = EvaluationContext>(
    name: string,
    input: DmnInput,
    opts: DmnEvaluateOptions = {},
  ): Promise<T[]> {
    const entry = this.registry.resolve(name);
    const decisionId = this.pickDecision(entry, opts);
    return this.runMulti<T>(name, decisionId, entry.decisions, this.toContext(input));
  }

  /** Evaluates single-hit XML that was never registered. The parse is memoised. */
  async evaluateXml<T = EvaluationContext>(
    xml: string,
    input: DmnInput,
    opts: DmnEvaluateOptions = {},
  ): Promise<T> {
    const { decisions, decisionId } = await this.parseAdhoc(xml, opts);
    return this.runSingle<T>(decisionId, decisionId, decisions, this.toContext(input));
  }

  /** Evaluates aggregating XML that was never registered. The parse is memoised. */
  async evaluateXmlAll<T = EvaluationContext>(
    xml: string,
    input: DmnInput,
    opts: DmnEvaluateOptions = {},
  ): Promise<T[]> {
    const { decisions, decisionId } = await this.parseAdhoc(xml, opts);
    return this.runMulti<T>(decisionId, decisionId, decisions, this.toContext(input));
  }

  /** Registers inline XML under a name. */
  register(name: string, xml: string, opts: DmnEvaluateOptions = {}): Promise<void> {
    return this.registry.addSource({ name, xml, decisionId: opts.decisionId });
  }

  /** Registers a `.dmn` file under a name, resolved against the module's `basePath`. */
  registerFile(name: string, path: string, opts: DmnEvaluateOptions = {}): Promise<void> {
    return this.registry.addSource({ name, path, decisionId: opts.decisionId });
  }

  /** Removes a registered source by name. */
  unregister(name: string): boolean {
    return this.registry.unregister(name);
  }

  has(name: string): boolean {
    return this.registry.has(name);
  }

  /** Every registered source name, sorted. */
  names(): string[] {
    return this.registry.names();
  }

  /**
   * A reusable handle bound to one decision's input and output types. The
   * lookup happens per call, so a handle may be taken before registration.
   */
  decision<TIn extends DmnInput, TOut>(
    name: string,
    opts: DmnEvaluateOptions = {},
  ): DmnDecisionHandle<TIn, TOut> {
    return {
      name,
      evaluate: (input: TIn): Promise<TOut> => this.evaluate<TOut>(name, input, opts),
      evaluateAll: (input: TIn): Promise<TOut[]> => this.evaluateAll<TOut>(name, input, opts),
    };
  }

  /**
   * Which decision inside a named source to run: the explicit one, the source's
   * declared entry, or the only one it holds.
   */
  protected pickDecision(entry: RegistryEntry, opts: DmnEvaluateOptions): string {
    const ids = Object.keys(entry.decisions);
    if (opts.decisionId !== undefined) {
      if (entry.decisions[opts.decisionId] === undefined) {
        throw new DmnUnknownDecisionError(entry.name, opts.decisionId, ids);
      }
      return opts.decisionId;
    }
    if (entry.entryDecisionId !== undefined) {
      return entry.entryDecisionId;
    }
    throw new DmnAmbiguousDecisionError(entry.name, ids);
  }

  /**
   * Narrows a caller's object to the evaluator's context shape. Safe: the
   * evaluator only ever reads keys off it, and it clones before mutating.
   */
  protected toContext(input: DmnInput): EvaluationContext {
    return input as EvaluationContext;
  }

  protected runSingle<T>(
    label: string,
    decisionId: string,
    decisions: ParsedDecisions,
    input: EvaluationContext,
  ): T {
    const table = decisions[decisionId].decisionTable;
    if (table.hitPolicy !== 'FIRST' && table.hitPolicy !== 'UNIQUE') {
      throw new DmnHitPolicyError(label, table.hitPolicy, 'evaluate', 'evaluateAll');
    }
    const result = this.run(label, decisionId, decisions, input) as EvaluationContext;
    if (this.options.onNoMatch === 'empty' || !this.isNoMatch(result, table.outputNames)) {
      return result as T;
    }
    if (this.options.onNoMatch === 'throw') {
      throw new DmnNoMatchError(label);
    }
    return null as T;
  }

  protected runMulti<T>(
    label: string,
    decisionId: string,
    decisions: ParsedDecisions,
    input: EvaluationContext,
  ): T[] {
    const table = decisions[decisionId].decisionTable;
    if (table.hitPolicy !== 'COLLECT' && table.hitPolicy !== 'RULE ORDER') {
      throw new DmnHitPolicyError(label, table.hitPolicy, 'evaluateAll', 'evaluate');
    }
    return this.run(label, decisionId, decisions, input) as T[];
  }

  protected run(
    label: string,
    decisionId: string,
    decisions: ParsedDecisions,
    input: EvaluationContext,
  ): EvaluationResult {
    try {
      return this.evaluator.evaluateDecision(decisionId, decisions, input);
    } catch (err: unknown) {
      throw new DmnEvaluationError(label, { cause: err });
    }
  }

  protected async parseAdhoc(
    xml: string,
    opts: DmnEvaluateOptions,
  ): Promise<{ decisions: ParsedDecisions; decisionId: string }> {
    let decisions = this.adhocCache.get(xml);
    if (decisions === undefined) {
      decisions = await this.parser.parseDmnXml(xml);
      this.adhocCache.set(xml, decisions);
    }

    const ids = Object.keys(decisions);
    if (ids.length === 0) {
      throw new DmnSourceLoadError('inline:adhoc', 'no decisions found in source');
    }

    if (opts.decisionId === undefined) {
      if (ids.length > 1) {
        throw new DmnAmbiguousDecisionError('inline:adhoc', ids);
      }
      return { decisions, decisionId: ids[0] };
    }

    if (decisions[opts.decisionId] === undefined) {
      throw new DmnUnknownDecisionError('inline:adhoc', opts.decisionId, ids);
    }
    return { decisions, decisionId: opts.decisionId };
  }

  /** A single-hit result is a miss when every declared output is `undefined`. */
  protected isNoMatch(result: EvaluationContext, outputNames: string[]): boolean {
    return outputNames.every((name) => resolvePath(result, name) === undefined);
  }
}
