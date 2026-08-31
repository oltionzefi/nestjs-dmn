# @oltionzefi/nestjs-dmn

A small, fully-typed NestJS module that parses **DMN 1.3** XML and evaluates decision tables. Built on [`dmn-moddle`](https://github.com/bpmn-io/dmn-moddle) (XML reader) and [`feelin`](https://github.com/nikku/feelin) (FEEL/S-FEEL interpreter). No native dependencies, no JVM, no JSON-format conversion — point it at a `.dmn` file from Camunda Modeler and you're done.

## Features

- One injectable service. Name your `.dmn` files on the module, then call `dmn.evaluate('tier', input)`.
- Many files, no collisions. Each source is addressed by the name you give it, so two files may both contain `<decision id="pricing">`.
- Sources from anywhere. `.dmn` files, inline XML, or a `DmnSourceProvider` that pulls them from a database or an API at bootstrap.
- Parsed once, not per request. Registered sources are read and parsed at startup; ad-hoc XML is memoised.
- Hit-policy safety. `evaluate()` handles `FIRST` / `UNIQUE`, `evaluateAll()` handles `COLLECT` / `RULE ORDER`, and calling the wrong one throws instead of returning a mistyped value.
- Full NestJS DI integration — standard `forRoot` / `forRootAsync`, optional `isGlobal`.
- DMN 1.3 namespace native; understands the FEEL unary tests Camunda Modeler emits.
- Pluggable output-cell decoding (`json` / `raw` / custom function) and label-to-variable mapping.
- Extensible by subclassing — every helper on the services is `protected`.
- Zero `any` in the public type surface; ships with its own `dmn-moddle` declarations.

## Installation

The package is published to GitHub Packages. Tell npm which registry to use for the `@oltionzefi` scope (one-time, in your project's `.npmrc`):

```
@oltionzefi:registry=https://npm.pkg.github.com
```

Then install:

```bash
npm install @oltionzefi/nestjs-dmn dmn-moddle feelin
```

`@nestjs/common` (10 or 11) and `reflect-metadata` are peer dependencies.

## Quick start

The example below routes an active user to a subscription tier based on their monthly active minutes and their account country. The `.dmn` file is anything you'd model in Camunda Modeler:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/" id="sub" name="Tier" namespace="https://example.com/tier">
  <decision id="tier" name="Subscription tier">
    <decisionTable id="dt" hitPolicy="FIRST">
      <input id="i1" label="Minutes"><inputExpression id="ie1" typeRef="integer"><text>monthlyMinutes</text></inputExpression></input>
      <input id="i2" label="Country"><inputExpression id="ie2" typeRef="string"><text>country</text></inputExpression></input>
      <output id="o1" name="plan" typeRef="string" />
      <output id="o2" name="discount" typeRef="number" />
      <rule id="r1">
        <inputEntry id="r1i1"><text>&gt;= 1500</text></inputEntry>
        <inputEntry id="r1i2"><text></text></inputEntry>
        <outputEntry id="r1o1"><text>"power"</text></outputEntry>
        <outputEntry id="r1o2"><text>0.2</text></outputEntry>
      </rule>
      <rule id="r2">
        <inputEntry id="r2i1"><text>[300..1500[</text></inputEntry>
        <inputEntry id="r2i2"><text>not("XX")</text></inputEntry>
        <outputEntry id="r2o1"><text>"standard"</text></outputEntry>
        <outputEntry id="r2o2"><text>0</text></outputEntry>
      </rule>
      <rule id="r3">
        <inputEntry id="r3i1"><text></text></inputEntry>
        <inputEntry id="r3i2"><text></text></inputEntry>
        <outputEntry id="r3o1"><text>"trial"</text></outputEntry>
        <outputEntry id="r3o2"><text>0</text></outputEntry>
      </rule>
    </decisionTable>
  </decision>
</definitions>
```

Wire the module, pointing it at your `.dmn` files:

```ts
import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { DmnModule } from '@oltionzefi/nestjs-dmn';

@Module({
  imports: [
    DmnModule.forRoot({
      basePath: join(__dirname, 'dmn'),
      decisions: [
        { name: 'tier', path: 'tier.dmn' },
        { name: 'risk', path: 'risk.dmn' },
      ],
    }),
  ],
})
export class AppModule {}
```

Inject `DmnService` and evaluate by name:

```ts
import { Injectable } from '@nestjs/common';
import { DmnService } from '@oltionzefi/nestjs-dmn';

interface TierInput {
  monthlyMinutes: number;
  country: string;
}

interface TierResult {
  plan: 'power' | 'standard' | 'trial';
  discount: number;
}

@Injectable()
export class SubscriptionRouter {
  constructor(private readonly dmn: DmnService) {}

  route(input: TierInput): Promise<TierResult> {
    return this.dmn.evaluate<TierResult>('tier', input);
  }
}
```

`router.route({ monthlyMinutes: 2400, country: 'DE' })` → `{ plan: 'power', discount: 0.2 }`.

The `.dmn` file is read and parsed once, at startup. `'tier'` is the name you gave that source — no lookup, no cast, no re-parsing per request.

## Configuration

### `DmnModule.forRoot(options)`

```ts
DmnModule.forRoot({
  // --- Decision sources ---

  // Loaded and registered at bootstrap. Each entry needs a unique `name`, plus
  // either a `path` or an `xml`. `decisionId` picks the entry decision when the
  // file holds more than one.
  decisions: [
    { name: 'tier', path: 'tier.dmn' },
    { name: 'risk', xml: RISK_XML },
    { name: 'sales', path: 'sales.dmn', decisionId: 'finalPrice' },
  ],

  // Base directory for relative `path` sources. Default: process.cwd()
  basePath: join(__dirname, 'dmn'),

  // What a failing source does at bootstrap:
  //   'warn' (default) — log it and keep booting; evaluating that decision throws
  //   'throw'          — abort application startup
  onLoadError: 'warn',

  // --- Evaluation ---

  // What a single-hit table returns when no rule matches:
  //   'empty' (default) — an object with every output undefined
  //   'null'            — null (widens the evaluate() return to T | null)
  //   'throw'           — a DmnNoMatchError
  onNoMatch: 'empty',

  // How many ad-hoc evaluateXml() parses to memoise. Default: 100. 0 disables.
  adhocCacheSize: 100,

  // --- Parsing ---

  // Restrict accepted hit policies — anything outside this list throws at parse time.
  supportedHitPolicies: ['FIRST', 'UNIQUE', 'COLLECT', 'RULE ORDER'],

  // How to decode output cell text:
  //   'json' (default) — JSON.parse, falling back to raw text
  //   'raw'            — always return the raw string
  //   (text) => unknown — custom decoder
  outputCellParser: 'json',

  // How to derive the context key from a DMN input label.
  // Default lowercases the first char and strips whitespace.
  labelToVariableName: (label) => label.toLowerCase().replace(/\s+/g, '_'),

  // --- Module ---

  // Register globally so it need only be imported once. Default: false
  isGlobal: false,

  // Fetch sources from outside the module — see "Sources from a database or an API".
  sourceProvider: { useClass: DbRuleProvider },

  // Modules whose exports `sourceProvider` needs.
  imports: [DbModule],

  // Register `decisions` and `sourceProvider` at bootstrap. Default: true.
  // false hands registration entirely to you.
  autoLoad: true,
});
```

### `DmnModule.forRootAsync(options)`

Useful when configuration depends on a runtime config service:

```ts
import { ConfigModule, ConfigService } from '@nestjs/config';
import { DmnModule, DmnModuleOptions } from '@oltionzefi/nestjs-dmn';

DmnModule.forRootAsync({
  isGlobal: true, // must be set here — Nest needs it before the factory runs
  imports: [ConfigModule],
  inject: [ConfigService],
  useFactory: (config: ConfigService): DmnModuleOptions => ({
    basePath: config.getOrThrow<string>('DMN_DIR'),
    decisions: [{ name: 'tier', path: 'tier.dmn' }],
  }),
});
```

## Public API

### `DmnService`

| Method | Purpose |
| --- | --- |
| `evaluate<T>(name, input, opts?)` | Evaluate a registered single-hit decision. Returns `T`. |
| `evaluateAll<T>(name, input, opts?)` | Evaluate a registered aggregating decision. Returns `T[]`. |
| `evaluateXml<T>(xml, input, opts?)` | Evaluate unregistered single-hit XML. The parse is memoised. |
| `evaluateXmlAll<T>(xml, input, opts?)` | Evaluate unregistered aggregating XML. The parse is memoised. |
| `register(name, xml, opts?)` | Register inline XML under a name at runtime. |
| `registerFile(name, path, opts?)` | Register a `.dmn` file under a name, relative to `basePath`. |
| `unregister(name)` | Remove a registered source. Returns whether anything was removed. |
| `has(name)` | Whether a source is registered under that name. |
| `names()` | Every registered source name, sorted. |
| `decision<TIn, TOut>(name, opts?)` | A reusable handle bound to one decision's input and output types. |

`opts` is `{ decisionId?: string }` — which decision inside the named source to run.

### Hit policies and return shape

Single-hit policies (`FIRST`, `UNIQUE`) return one object; aggregating policies (`COLLECT`, `RULE ORDER`) return an array. The two are separate methods so neither call site needs a cast or a union:

```ts
const tier = await dmn.evaluate<Tier>('tier', input);      // Tier
const recs = await dmn.evaluateAll<Rec>('recs', input);    // Rec[]

await dmn.evaluate('recs', input);
// → DmnHitPolicyError: Decision "recs" uses hit policy COLLECT,
//   which evaluate() does not support — use evaluateAll() instead.
```

The check runs against the parsed table before evaluation, so it cannot be wrong.

### Registering decisions

Every source is registered under a **name you choose**, and that name is how you address it. A single-decision file needs nothing more:

```ts
DmnModule.forRoot({
  decisions: [
    { name: 'tier', path: 'tier.dmn' },
    { name: 'risk', path: 'risk.dmn' },
  ],
});

await dmn.evaluate('tier', input);
await dmn.evaluate('risk', input);
```

Because the name is the address, the `<decision id>`s inside a file are scoped to it. Two files may both contain `<decision id="pricing">` without conflicting — only duplicate **names** throw (`DmnDuplicateSourceError`). Registration is atomic: a rejected source registers nothing.

For a file holding several decisions, pass `{ decisionId }` at the call:

```ts
DmnModule.forRoot({ decisions: [{ name: 'sales', path: 'sales.dmn' }] });

await dmn.evaluate('sales', input, { decisionId: 'pricing' });
await dmn.evaluate('sales', input, { decisionId: 'discount' });
```

Or name one of them the source's **entry decision**, so the bare name resolves to it:

```ts
DmnModule.forRoot({
  decisions: [{ name: 'sales', path: 'sales.dmn', decisionId: 'pricing' }],
});

await dmn.evaluate('sales', input);                            // → pricing
await dmn.evaluate('sales', input, { decisionId: 'discount' }); // still reachable
```

A multi-decision source with no entry decision and no `{ decisionId }` throws `DmnAmbiguousDecisionError`, listing what it holds. A `decisionId` the source does not contain throws `DmnUnknownDecisionError`.

`names()` lists one entry per registered source:

```ts
dmn.names(); // ['risk', 'sales', 'tier']
```

### Sources from a database or an API

DMN often lives somewhere the module cannot reach on its own. Implement
`DmnSourceProvider` as an ordinary injectable — it gets full constructor DI — and hand
it to the module. Its `load()` runs once at bootstrap:

```ts
import { Injectable } from '@nestjs/common';
import { DmnDecisionSource, DmnSourceProvider } from '@oltionzefi/nestjs-dmn';

@Injectable()
export class DbRuleProvider implements DmnSourceProvider {
  constructor(private readonly db: RuleRepository) {}

  async load(): Promise<DmnDecisionSource[]> {
    const rules = await this.db.findActive();
    return rules.map((rule) => ({ name: rule.name, xml: rule.xml }));
  }
}
```

```ts
@Module({
  imports: [
    DmnModule.forRoot({
      imports: [DbModule],                        // where RuleRepository comes from
      sourceProvider: { useClass: DbRuleProvider },
    }),
  ],
})
export class AppModule {}
```

`sourceProvider` also takes `{ useExisting }` and `{ useFactory, inject }`. Because a
`useClass` provider is registered under its own token, tests can swap it with the
standard Nest override:

```ts
Test.createTestingModule({ imports: [DmnModule.forRoot({ sourceProvider: { useClass: DbRuleProvider } })] })
  .overrideProvider(DbRuleProvider)
  .useValue({ load: () => [{ name: 'stubbed', xml: STUB_XML }] })
  .compile();
```

For something simpler than a class, `decisions` also accepts a function:

```ts
DmnModule.forRootAsync({
  imports: [DbModule],
  inject: [RuleRepository],
  useFactory: (db: RuleRepository): DmnModuleOptions => ({
    decisions: async () => (await db.findActive()).map((r) => ({ name: r.name, xml: r.xml })),
  }),
});
```

Statically declared `decisions` are registered first, then whatever `sourceProvider`
returns — so a `decisions` entry wins a name clash against the external store.

If the factory or the provider itself throws, `onLoadError` decides: `'warn'` (default)
logs it and boots with whatever else loaded, `'throw'` aborts startup.

### Taking registration over

`autoLoad: false` stops the module registering anything at bootstrap, leaving it to you:

```ts
DmnModule.forRoot({ autoLoad: false, sourceProvider: { useClass: DbRuleProvider } });
```

Register by hand whenever you like:

```ts
await dmn.register('tier', xml);
await dmn.registerFile('risk', 'risk.dmn');
```

Or run the configured `decisions` and `sourceProvider` yourself, once whatever they
depend on is ready — migrations, a feature flag, a warm cache:

```ts
@Injectable()
export class RulesBootstrap implements OnApplicationBootstrap {
  constructor(
    private readonly registry: DmnRegistryService,
    private readonly migrations: MigrationRunner,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.migrations.settled();
    await this.registry.loadConfiguredSources();
  }
}
```

`unregister(name)` removes that source and frees the name for reuse — that plus
`register()` is all you need to swap a rule table without a redeploy.

### Bootstrap and failures

Registered sources load eagerly during `OnModuleInit`. By default a failure is logged through Nest's `Logger` and the application still boots — evaluating that decision then throws the recorded `DmnSourceLoadError`, and it is named in the "not found" message for any other lookup. Set `onLoadError: 'throw'` to abort startup instead, so a malformed `.dmn` fails the deploy rather than a request.

### Ad-hoc XML

When the DMN is not known ahead of time, `evaluateXml` takes it directly. Parses are memoised by XML string in a bounded LRU (`adhocCacheSize`, default 100), so repeated calls with the same document parse once:

```ts
await dmn.evaluateXml<TierResult>(xml, input);
```

If the XML holds more than one decision, pass `{ decisionId }` — there is no implicit "first decision" fallback:

```ts
await dmn.evaluateXml<Badge>(drgXml, input, { decisionId: 'label' });
```

### Errors

Every error extends `DmnError`, which extends `Error`. Wrapping errors carry the original as the standard `cause` field.

| Class | Thrown when |
| --- | --- |
| `DmnDecisionNotFoundError` | No source is registered under that name. Lists the known names. |
| `DmnHitPolicyError` | `evaluate()` on an aggregating table, or `evaluateAll()` on a single-hit one. |
| `DmnSourceLoadError` | A source could not be read or parsed. |
| `DmnDuplicateSourceError` | That name is already taken by another source. |
| `DmnAmbiguousDecisionError` | The source holds several decisions and none was chosen. |
| `DmnUnknownDecisionError` | The requested `decisionId` is not in that source. |
| `DmnEvaluationError` | Evaluation threw. The FEEL failure is on `cause`. |
| `DmnNoMatchError` | No rule matched, under `onNoMatch: 'throw'`. |

```ts
try {
  await dmn.evaluate('tier', input);
} catch (err) {
  if (err instanceof DmnEvaluationError) {
    logger.error(err.message, err.cause);
  }
}
```

### Types

```ts
interface ParsedRule {
  number: number;
  inputValues: string[];   // FEEL unary tests, one per input column
  outputValues: unknown[]; // decoded per the configured outputCellParser
}

interface ParsedDecisionTable {
  hitPolicy: 'FIRST' | 'UNIQUE' | 'COLLECT' | 'RULE ORDER';
  inputExpressions: string[];
  outputNames: string[];
  rules: ParsedRule[];
}

interface ParsedDecision {
  decisionTable: ParsedDecisionTable;
  requiredDecisions: string[];
}

type ParsedDecisions = Record<string, ParsedDecision>;
type EvaluationContext = { [key: string]: unknown };
type EvaluationResult = EvaluationContext | EvaluationContext[];
```

## Low-level API

`DmnService` is built on two services that remain fully supported. Reach for them when you need to parse and evaluate as separate steps, or to customise behaviour by subclassing.

| Service | Method | Purpose |
| --- | --- | --- |
| `DmnParserService` | `parseDmnXml(xml)` | Parse a DMN XML document into a `ParsedDecisions` map. |
| `DmnEvaluatorService` | `evaluateDecision(id, decisions, context)` | Evaluate a parsed decision (with DRG-style required decisions) against a context. |

`evaluateDecision` does not mutate the context you pass it — it clones on the way in and returns the outputs.

### Extending the services

Every helper on `DmnParserService` and `DmnEvaluatorService` is `protected`, so subclassing is the supported extension path:

```ts
import { Injectable } from '@nestjs/common';
import { DmnParserService } from '@oltionzefi/nestjs-dmn';

@Injectable()
export class StrictDmnParserService extends DmnParserService {
  protected override parseInputCell(text: string | undefined): string {
    const value = super.parseInputCell(text);
    if (value === '-' && process.env.NODE_ENV === 'production') {
      throw new Error('Blank input cells are not allowed in production DMN files.');
    }
    return value;
  }
}
```

Register the subclass in your module:

```ts
@Module({
  imports: [DmnModule.forRoot()],
  providers: [{ provide: DmnParserService, useClass: StrictDmnParserService }],
  exports: [DmnParserService],
})
export class AppModule {}
```

## Migrating from 0.1.x

`DmnParserService` and `DmnEvaluatorService` are unchanged in shape and still exported — existing code keeps compiling. Two runtime behaviours changed.

**`evaluateDecision` no longer mutates the context you pass it.** Required-decision results now come back on the result instead of being written into your input object:

```ts
// 0.1.x
const context = { score: 90 };
evaluator.evaluateDecision('discount', decisions, context);
context.tier; // 'high' — written in by the upstream decision

// 1.0.0
const context = { score: 90 };
const result = evaluator.evaluateDecision('discount', decisions, context);
context.tier;  // undefined — your object is untouched
result;        // read the outputs here
```

The `{ ...input }` defensive spread that 0.1.x examples used is no longer needed — and never worked for nested values anyway.

**Object-valued output cells are copied into results** rather than shared with the parsed table, so two evaluations of the same rule return distinct objects. Code comparing them with `===` must compare by value instead.

The recommended migration is to drop both services in favour of `DmnService`, which also removes the per-request re-parse the 0.1.x quick start performed:

```ts
// 0.1.x — re-parses the XML on every call
const decisions = await this.parser.parseDmnXml(xml);
const [decisionId] = Object.keys(decisions);
return this.evaluator.evaluateDecision(decisionId, decisions, { ...input }) as TierResult;

// 1.0.0 — parsed once at startup, addressed by the name you registered
return this.dmn.evaluate<TierResult>('tier', input);
```

## What this library is *not*

- It is not a DMN modeler. Author your `.dmn` files in Camunda Modeler, dmn-js, or any DMN 1.3 editor and feed the XML in.
- It does not currently implement the `PRIORITY`, `ANY`, or `OUTPUT ORDER` hit policies — PRs welcome.
- It does not depend on or vendor any Camunda runtime; the only deps are `dmn-moddle` and `feelin`.

## Development

This package uses [pnpm](https://pnpm.io). The `packageManager` field in `package.json` pins the exact version Corepack will use.

```bash
pnpm install
pnpm build
pnpm test
pnpm lint
pnpm format
```

## Continuous integration & publishing

- [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs `lint`, `format:check`, `build`, and `test` on every push and pull request against `main`.
- [`.github/workflows/publish.yml`](.github/workflows/publish.yml) builds the package and publishes it to GitHub Packages on every published GitHub Release. The job uses `GITHUB_TOKEN` and respects the `publishConfig.registry` field in `package.json`.

To cut a release, bump the version in `package.json`, push a `vX.Y.Z` tag, and create a GitHub Release pointing at it — the workflow does the rest.

## License

MIT © [Oltion Zefi](https://oltionzefi.com)
