# Changelog

## 1.0.0

### Added

- `DmnService` — a single injectable facade: `evaluate`, `evaluateAll`, `evaluateXml`,
  `evaluateXmlAll`, `register`, `registerFile`, `unregister`, `has`, `names`, `decision`.
- `DmnRegistryService` — a source registry populated from `DmnModule.forRoot({ decisions })`
  and mutable at runtime. Every source is registered under a **name you choose**, and that
  name selects the file. Decision ids are scoped to their source, so two files may both
  contain `<decision id="pricing">` without conflicting; only duplicate names are rejected.
- `{ decisionId }` on both the source and the call, to pick a decision inside a file that
  holds several. A source's `decisionId` makes it that source's entry decision.
- Eager, warn-only source loading at bootstrap; `onLoadError: 'throw'` to fail fast instead.
- Hit-policy guard: `evaluate()` rejects aggregating tables and `evaluateAll()` rejects
  single-hit tables, both with a `DmnHitPolicyError` naming the method to use.
- Parse caching — registered sources parse once at startup, and ad-hoc `evaluateXml` parses
  are memoised in a bounded LRU (`adhocCacheSize`, default 100).
- Error hierarchy rooted at `DmnError`: `DmnDecisionNotFoundError`, `DmnHitPolicyError`,
  `DmnSourceLoadError`, `DmnDuplicateSourceError`, `DmnAmbiguousDecisionError`,
  `DmnUnknownDecisionError`, `DmnEvaluationError`, `DmnNoMatchError`.
- `DmnSourceProvider` — an injectable that supplies sources from outside the module (a
  database, object storage, an API). Registered via the `sourceProvider` option as
  `{ useClass }`, `{ useExisting }` or `{ useFactory, inject }`, and run once at
  bootstrap after any statically declared `decisions`.
- `decisions` also accepts a factory function, for when the list must be computed.
- `autoLoad` (default `true`) — set `false` to take registration over entirely.
  `DmnRegistryService.loadConfiguredSources()` runs the configured sources on demand.
- New options: `decisions`, `basePath`, `onLoadError`, `adhocCacheSize`, `onNoMatch`,
  `isGlobal`, `sourceProvider`, `imports`, `autoLoad`.
- `DmnInput` — the input type the facade accepts. Wider than `EvaluationContext` so that
  caller-defined `interface`s work without an index signature or a cast.

### Changed (breaking)

- `DmnEvaluatorService.evaluateDecision` no longer mutates the context it is given. Required
  decision results are returned rather than written into the caller's object.
- Object and array output values are cloned into each result instead of being shared with the
  parsed decision table.

`DmnParserService` and `DmnEvaluatorService` remain exported and supported as the low-level
API. See "Migrating from 0.1.x" in the README.

## 0.1.0

- Initial release: DMN 1.3 parsing and decision-table evaluation for NestJS.
