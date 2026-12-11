export class ObjectMutator<T extends Record<any, any> | any[]> {
    static #forbidden = new Set([ '__proto__', 'constructor', 'prototype' ]);

    #value: T;
    get value(): T {
        return this.#value;
    }

    constructor(value: T) {
        this.#value = value;
    }

    /**
     * @throws {Error} If a segment of the path is `__proto__`, `constructor` or `prototype`.
     */
    #parsePath(path: string): (string | number)[] {
        return Array.from(path
            .split('.')
            .map(x => {
                if (ObjectMutator.#forbidden.has(x)) {
                    throw new Error(`The path "${path}" has a forbidden segment "${x}".`);
                } else if (x.match(/^[0-9]*$/gi)) {
                    return parseInt(x);
                } else {
                    return x;
                }
            })
        );
    }

    /**
     * Gets the value at the given path. Only own properties are walked.
     * @throws {Error} If a segment of the path is `__proto__`, `constructor` or `prototype`.
     */
    get<T = any>(path: string): T {
        let target: any = this.#value;
        const parsedPath = this.#parsePath(path);
        for (const prop of parsedPath) {
            if (!Object.hasOwn(target, prop)) {
                return undefined as T;
            }

            target = target[prop];
            if (target == null) {
                return target;
            }
        }

        return target;
    }

    /**
     * Sets the value at the given path, creating the missing objects and arrays. Only own
     * properties are walked: an inherited property is shadowed, never modified.
     * @throws {Error} If a segment of the path is `__proto__`, `constructor` or `prototype`.
     */
    set(path: string, value: any): void {
        const parsedPath = this.#parsePath(path);
        if (parsedPath.length === 0) {
            return;
        }

        let target: any = this.#value;
        while (parsedPath.length > 0) {
            const prop = parsedPath.shift() as string | number;
            if (parsedPath.length === 0) {
                target[prop] = value;

            } else {
                if (!Object.hasOwn(target, prop) || target[prop] == null) {
                    if (typeof parsedPath.at(0) === 'number') {
                        target[prop] = [];

                    } else {
                        target[prop] = {};

                    }
                }

                target = target[prop];
            }
        }
    }
}
