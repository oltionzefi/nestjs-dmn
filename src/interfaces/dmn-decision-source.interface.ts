/** A DMN source read from disk. */
export interface DmnFileSource {
  /**
   * The name this source is addressed by. `dmn.evaluate('<name>', input)`
   * selects this file. Must be unique across registered sources.
   */
  name: string;
  /** Absolute, or relative to the module's `basePath`. */
  path: string;
  xml?: never;
  /**
   * Which decision inside the source `evaluate(name, input)` runs. Optional for
   * a single-decision file; without it, a multi-decision file requires an
   * explicit `{ decisionId }` at every call.
   */
  decisionId?: string;
}

/** A DMN source supplied as an XML string. */
export interface DmnInlineSource {
  name: string;
  xml: string;
  path?: never;
  decisionId?: string;
}

export type DmnDecisionSource = DmnFileSource | DmnInlineSource;
