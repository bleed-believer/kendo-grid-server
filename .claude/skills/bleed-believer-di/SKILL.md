---
name: bleed-believer-di
description: >
  Apply a specific Dependency Injection (DI) pattern to Node.js + TypeScript projects that use
  @bleed-believer/cli as their build/run toolchain. This skill MUST be consulted any time Claude
  generates, modifies, or reviews TypeScript code in a project that has @bleed-believer/cli in
  its dependencies — this includes creating or editing features, helpers, tests, barrels, or
  project configuration. Do not wait to be asked explicitly; apply this skill automatically
  whenever the project context matches. Also trigger when the user says "use the DI skill",
  "apply the DI pattern", "follow the bleed-believer pattern", or asks to implement DI, scaffold
  a new feature, add tests, or restructure a module. Do NOT apply this skill to projects that
  do not use @bleed-believer/cli.
---

# bleed-believer DI Pattern

This skill defines the architecture, file structure, code style, and DI conventions for
Node.js + TypeScript projects using `@bleed-believer/cli`.

---

## 1. Applicability Check

Before applying this skill, verify:

- The project is Node.js + TypeScript
- `@bleed-believer/cli` is present in `package.json` (dependencies or devDependencies)

If either condition fails, **do not apply this skill**.

---

## 2. Minimum Project Configuration

### `tsconfig.json`
```json
{
    "compilerOptions": {
        "moduleResolution": "node16",
        "module": "node20",
        "target": "es2025",

        "verbatimModuleSyntax": true,
        "sourceMap": true,
        "strict": true,

        "rootDir": "src",
        "outDir": "dist"
    }
}
```

### `tsconfig.build.json`
```json
{
    "extends": "./tsconfig.json",
    "compilerOptions": {
        "sourceMap": false
    },
    "exclude": [
        "src/**/*.fake.ts",
        "src/**/*.mock.ts",
        "src/**/*.stub.ts",
        "src/**/*.test.ts"
    ]
}
```

Always target ESM and push toward the most recent stable runtime. Expand the `exclude` list
in `tsconfig.build.json` as new test-related file patterns appear (e.g. `.spec.ts`).

### `package.json` (minimum required scripts)
```json
{
  "type": "module",
  "version": "0.0.0",
  "scripts": {
    "watch": "bleed build --config ./tsconfig.build.json --watch",
    "build": "bleed build --config ./tsconfig.build.json",
    "start": "bleed start ./src/index.ts --",
    "test":  "node --import @bleed-believer/cli --test --"
  }
}
```

`@bleed-believer/cli` is **only** build/run/test tooling. It has no role in runtime DI resolution.
For production, transpile with `build` and execute the compiled output directly.

---

## 3. Source Structure

All source code lives under `./src`, and the default is a single `./src/index.ts`:

- If the project is a **library/module**: `src/index.ts` is the public barrel (re-exports everything public).
- If the project is an **executable app**: `src/index.ts` is the application entrypoint.

### Exception: libraries with mutually exclusive entrypoints

A single root barrel is wrong when the library's public surface splits into parts that **cannot
coexist in one import graph** — typically because they target different runtimes. The canonical
case is a package with a browser-safe half and a Node-only half: a root barrel that re-exports
both drags the Node half (and its dependencies) into every browser bundle that touches the
client, and the bundler fails to resolve `node:*` built-ins.

Diagnostic: if importing the root barrel would force a consumer to pull in code that **cannot
run in their target environment**, the root barrel must not exist. Convenience for the consumer
who wants everything is not a reason to keep it — that consumer just imports from both subpaths.

When this applies, the library has **one barrel per entrypoint** at the root of `src/`, named
after the entrypoint, and **no `src/index.ts` at all**:

```
src/
├── client.ts          # browser-safe barrel — no `node:*`, no Node-only deps in its import graph
├── server.ts          # Node barrel
├── client.test.ts     # each entrypoint barrel gets its own test, importing through the barrel
├── server.test.ts
└── feature-name/      # feature folders are unchanged (see below)
```

The `package.json` must match, or the package lies to its consumers:

```json
{
  "exports": {
    "./client": { "types": "./dist/client.d.ts", "import": "./dist/client.js" },
    "./server": { "types": "./dist/server.d.ts", "import": "./dist/server.js" }
  },
  "sideEffects": false
}
```

Hard rules for this layout:

- **Never declare `"."` in `exports`.** The root import must fail with `ERR_PACKAGE_PATH_NOT_EXPORTED`.
- **Never keep `main` or `types`** at the top level. With `exports` present and no `"."`, Node
  rejects the root import while legacy tooling (old bundlers, `moduleResolution: node10`) still
  resolves `main` — so the package behaves differently depending on who reads it. Delete both fields.
- A name may mean different things on each side (e.g. a `WebSocketObject` type that models a `ws`
  socket on the server and a browser `WebSocket` on the client). With no root barrel, these never
  collide: each entrypoint exports its own, and the consumer takes the one for the side they mean.
- Verify by packing the library (`npm pack`) and importing it from a throwaway consumer project:
  each subpath must resolve, and the bare root import must be rejected. Passing tests do not prove
  the `exports` map is correct — tests import source files directly and never exercise it.

Everything below (feature folders, DI, fakes, tests, import order, style) is unchanged: this
exception only governs how the public surface is exposed, not how it is built.

### Feature folder layout

Each feature/utility lives in its own folder under `src/`:

```
src/
└── feature-name/
    ├── interfaces/
    │   ├── feature-name.inject.ts   # DI injection interface
    │   └── index.ts                  # barrel for all interfaces
    ├── feature-name.ts               # main class
    ├── feature-name.fake.ts          # fake implementation for testing
    ├── feature-name.test.ts          # unit tests (node:test)
    └── index.ts                      # public barrel for this feature
```

Only what is explicitly re-exported from a feature's `index.ts` is considered public.

---

## 4. DI Pattern

### 4.1 Injection Interface

Defined in `interfaces/feature-name.inject.ts`. All properties are **optional**:

```ts
export interface FeatureNameInject {
    someMethod?(arg: string): Promise<Result>;
    anotherMethod?(arg: number): void;
}
```

### 4.2 Main Class

The class stores a `Required<FeatureNameInject>` internally and resolves each method
in the constructor, falling back to the real implementation:

```ts
import type { FeatureNameInject } from './interfaces/feature-name.inject.js';

import { realSomeMethod, realAnotherMethod } from 'some-real-lib';

export class FeatureName {
    #injected: Required<FeatureNameInject>;

    constructor(inject?: FeatureNameInject) {
        this.#injected = {
            someMethod:    inject?.someMethod?.bind(inject)    ?? realSomeMethod,
            anotherMethod: inject?.anotherMethod?.bind(inject) ?? realAnotherMethod
        };
    }

    // ... methods use this.#injected.*
}
```

Key rules:
- Use `?.bind(inject)` to preserve context when wrapping injected methods.
- Use `??` (nullish coalescing) for fallback to real implementations, never `||`.
- Private fields use `#` (native JS private, not TypeScript `private`).

### 4.3 Fake (for testing)

Defined in `feature-name.fake.ts`. Implements `FeatureNameInject` with controlled/inspectable
behavior. No external mocking libraries. State is stored in private fields and exposed via
getters for test assertions:

```ts
import type { FeatureNameInject } from './interfaces/index.js';

export class FeatureNameFake implements FeatureNameInject {
    #someState: SomeType;
    get someState(): SomeType {
        return this.#someState;
    }

    constructor(initialState: SomeType) {
        this.#someState = initialState;
    }

    async someMethod(arg: string): Promise<Result> {
        // controlled implementation
    }
}
```

### 4.4 Tests

Use `node:test` and `node:assert`. No external test libraries.

**Every `.ts` file that contains logic — including helpers, utilities, and internal sub-classes —
MUST have a corresponding `.test.ts` file. This is a hard requirement with no exceptions.
Delivering a logic file without its test is an incomplete deliverable.**

When a feature depends on another feature (e.g. `FeatureB` uses `JSONFile`), **create a fake
of that dependency and inject it**. Never test a dependency's behavior from within another
feature's test — each feature is responsible for its own tests.

```ts
import { deepStrictEqual } from 'node:assert';
import { describe, it } from 'node:test';

import { FeatureNameFake } from './feature-name.fake.js';
import { FeatureName } from './feature-name.js';

describe('FeatureName class', () => {
    it('should do something', async () => {
        const fake = new FeatureNameFake(/* initial state */);
        const instance = new FeatureName(fake);
        // ...
        deepStrictEqual(actual, expected);
    });
});
```

---

## 5. Import Ordering

### Rule: all `import type` statements come first.

If there are few imports total, group all types together at the top without separation.
If there are many imports, apply the same grouping logic as normal imports (see below) but
for types.

### Normal import order:
1. Node built-ins and third-party packages — sorted **descending by length** of the imported symbols list
2. *(blank line)*
3. Local project imports — sorted **descending by length** of the imported symbols list

### Full example (many imports):
```ts
import type { ThirdPartyTypeA, ThirdPartyTypeB } from 'third-party';
import type { NodeType } from 'node:something';

import type { LocalTypeA, LocalTypeB } from './interfaces/index.js';
import type { OtherType } from './other.js';

import { readFile, writeFile } from 'node:fs/promises';
import { something } from 'third-party';

import { MyClass } from './my-class.js';
import { util } from './util.js';
```

### Full example (few imports):
```ts
import type { ThirdPartyType } from 'third-party';
import type { LocalType } from './interfaces/index.js';

import { readFile } from 'node:fs/promises';

import { MyClass } from './my-class.js';
```

### Additional rules:
- Use `.js` extension in local imports by default (required for ESM with `node16` moduleResolution).
  You may use `.ts` extensions only if the project's `tsconfig.json` explicitly sets both
  `"allowImportingTsExtensions": true` and `"noEmit": true`.
- `import * as` and default imports go last within their group.
- Never mix `import type` with value imports in the same statement.

---

## 6. Code Style Rules

- Always use native private fields (`#field`), never TypeScript `private`.
- No `any` unless there is an explicit, justified comment explaining why.
- Do not use decorators unless the project's `tsconfig.json` explicitly enables them
  (i.e. `experimentalDecorators: true` and/or `emitDecoratorMetadata: true`). The base
  configuration does not enable them; only add decorator usage if the project requires it
  (e.g. TypeORM).
- Prefer `async/await` over raw `.then()` chains.
- All public API of a feature is exported only through its root `index.ts`.
- Interface files live exclusively inside the `interfaces/` subfolder of their feature.
- A feature's `interfaces/index.ts` is the only barrel that re-exports interfaces to the outside.

### Single Responsibility Principle (SRP)

**Each class must have one and only one reason to change.** If a class handles persistence,
parsing, *and* validation, those are three classes. Orchestration (coordinating multiple
classes toward a goal) is itself a valid single responsibility.

Diagnostic: if you can only describe what a class does by using "and", it violates SRP and
must be split. The resulting pieces each get their own file, fake (if needed), and test.

### One class per file — no utility dumping

**Avoid putting multiple functions or classes into a single file.** Each meaningful unit of
logic should live in its own file. If a feature requires helper utilities, extract them into
separate files within the same feature folder, each with:

- Its own file (`feature-name.helper-thing.ts`)
- Its own fake if it has injectable dependencies (`feature-name.helper-thing.fake.ts`)
- **Its own test file (`feature-name.helper-thing.test.ts`) — mandatory, no exceptions**

Example of a feature with internal utilities:

```
src/
└── feature-name/
    ├── interfaces/
    │   ├── feature-name.inject.ts
    │   ├── feature-name.helper-thing.inject.ts   # only if helper-thing needs DI
    │   └── index.ts
    ├── feature-name.ts                            # main class
    ├── feature-name.fake.ts                       # fake for main class
    ├── feature-name.test.ts                       # tests for main class
    ├── feature-name.helper-thing.ts               # internal utility
    ├── feature-name.helper-thing.fake.ts          # fake for utility (if needed)
    ├── feature-name.helper-thing.test.ts          # tests for utility — REQUIRED
    └── index.ts
```

The main class imports its internal utilities as regular local imports — no DI needed for
intra-feature dependencies unless the utility itself has external side effects worth isolating.

### Class member ordering

Members are grouped by visibility in this strict order, with **one blank line between groups**:

1. **Private** (using `#`)
2. **Protected**
3. **Public**

Within each group, all members (properties and methods alike) are sorted **from longest name
to shortest**. Same-length names may appear in any order, but must remain consistent.

```ts
export class Example {
    #longPrivateProperty: string;
    #injected: Required<ExampleInject>;
    #data: number;

    protected mediumProtectedMethod(): void { ... }
    protected go(): void { ... }

    longPublicMethodName(arg: string): Promise<void> { ... }
    publicMethod(): string { ... }
    init(): void { ... }
}
```

`constructor` is always placed **after all private fields and before any other methods**,
regardless of this ordering rule — it is the single exception.

### Maximum 4 parameters per function or method

**No function or method may accept more than 4 parameters.** This is a hard limit — if a
signature exceeds it, the design must be reconsidered before proceeding. Do not pad parameters
into an object purely to game the count; solve the underlying design problem.

Common refactoring strategies when the limit is exceeded:

- **Introduce a params object:** group related parameters into a named interface and pass
  a single object instead. Only valid when the parameters are genuinely cohesive.

  ```ts
  // ❌ 5 parameters — violates the rule
  function createReport(title: string, author: string, date: Date, format: string, draft: boolean): Report { ... }

  // ✅ cohesive params grouped into an interface
  interface CreateReportParams {
      title:  string;
      author: string;
      date:   Date;
      format: string;
      draft:  boolean;
  }
  function createReport(params: CreateReportParams): Report { ... }
  ```

- **Split responsibilities:** if the parameters belong to different concerns, the function
  is doing too much — split it into smaller functions (see SRP above).

- **Promote parameters to class state:** if several parameters are always passed together
  across multiple calls, they likely belong as fields on a class, not as repeated arguments.

When reviewing or generating code, **scan every function and method signature**. Any violation
must be resolved — not noted as a TODO — before the deliverable is complete.

---

## 7. Reference

See `references/example.md` for a complete annotated example of a feature following this pattern
end-to-end (interfaces → main class → fake → tests → barrels).
