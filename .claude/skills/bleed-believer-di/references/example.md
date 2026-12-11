# Complete Feature Example: `JSONFile`

This is a fully annotated end-to-end example of a feature following the bleed-believer DI pattern.

---

## File tree

```
src/
└── json-file/
    ├── interfaces/
    │   ├── json-file.inject.ts
    │   └── index.ts
    ├── json-file.ts
    ├── json-file.fake.ts
    ├── json-file.test.ts
    └── index.ts
```

---

## `src/json-file/interfaces/json-file.inject.ts`

All methods are optional. The interface only declares what can be overridden.

```ts
export interface JSONFileInject {
    readFile?(
        path: string,
        encoding: 'utf-8'
    ): Promise<string>;

    writeFile?(
        path: string,
        buffer: Buffer
    ): Promise<void>;
}
```

---

## `src/json-file/interfaces/index.ts`

Barrel — re-exports all interfaces in this folder.

```ts
export type { JSONFileInject } from './json-file.inject.js';
```

---

## `src/json-file/json-file.ts`

Main class. Uses `Required<JSONFileInject>` internally and resolves each method in the
constructor. Falls back to real `node:fs/promises` implementations.

```ts
import type { JSONFileInject } from './interfaces/json-file.inject.js';

import { readFile, writeFile } from 'node:fs/promises';

export class JSONFile<T> {
    #injected: Required<JSONFileInject>;
    #path: string;

    constructor(path: string, inject?: JSONFileInject) {
        this.#path = path;
        this.#injected = {
            readFile:   inject?.readFile?.bind(inject)  ?? readFile,
            writeFile:  inject?.writeFile?.bind(inject) ?? writeFile
        };
    }

    async load(): Promise<T> {
        const text = await this.#injected.readFile(this.#path, 'utf-8');
        const json = JSON.parse(text);
        return json;
    }

    save(data: T): Promise<void> {
        const text = JSON.stringify(data);
        const byte = Buffer.from(text, 'utf-8');
        return this.#injected.writeFile(this.#path, byte);
    }
}
```

---

## `src/json-file/json-file.fake.ts`

Fake implementation. Stores state internally and exposes it via getters for test assertions.
No external mocking libraries.

```ts
import type { JSONFileInject } from './interfaces/index.js';

export class JSONFileFake implements JSONFileInject {
    #path: string;
    get path(): string {
        return this.#path;
    }

    #data: any;
    get data(): any {
        return this.#data;
    }

    constructor(path: string, data: any) {
        this.#path = path;
        this.#data = data;
    }

    async readFile(path: string, __: 'utf-8'): Promise<string> {
        if (path !== this.#path) {
            throw new Error(`The path "${path}" doesn't exists`);
        }

        return JSON.stringify(this.#data, null, 4);
    }

    async writeFile(_: string, buffer: Buffer): Promise<void> {
        const text = buffer.toString('utf-8');
        this.#data = JSON.parse(text);
    }
}
```

---

## `src/json-file/json-file.test.ts`

Tests using `node:test` and `node:assert`. The fake is injected to avoid real filesystem I/O.

```ts
import { deepStrictEqual, fail } from 'node:assert';
import { describe, it } from 'node:test';

import { JSONFileFake } from './json-file.fake.js';
import { JSONFile } from './json-file.js';

describe('JSONFile class', () => {
    it('Load a file with data', async () => {
        const fake = new JSONFileFake('/path/to/file.json', {
            foo: 666,
            bar: 999
        });

        const jsonFile = new JSONFile('/path/to/file.json', fake);
        const data = await jsonFile.load();
        deepStrictEqual(data, {
            foo: 666,
            bar: 999
        });
    });

    it('Load a file with data and fail', async () => {
        const fake = new JSONFileFake('/path/to/file.json', {
            foo: 666,
            bar: 999
        });

        const jsonFile = new JSONFile('/path/to/caca.json', fake);
        const resp = await jsonFile
            .load()
            .catch(err => err);

        if (!(resp instanceof Error)) {
            fail(`The promise must be rejected`);
        }
    });

    it('Save data into a file', async () => {
        const fake = new JSONFileFake('/path/to/file.json', null);
        const jsonFile = new JSONFile('/path/to/file.json', fake);
        await jsonFile.save({
            foo: 666,
            bar: 999
        });

        deepStrictEqual(fake.data, {
            foo: 666,
            bar: 999
        });
    });
});
```

---

## `src/json-file/index.ts`

Public barrel. Only exports what external consumers need.

```ts
export type { JSONFileInject } from './interfaces/index.js';
export { JSONFile } from './json-file.js';
```

Note: `JSONFileFake` is intentionally **not** exported here. Fakes are test infrastructure,
not public API.
