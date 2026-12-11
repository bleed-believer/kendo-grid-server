import { QuerystringError } from '../querystring-error/index.js';

/**
 * Parses and validates a field name received from the client, such as `name` or
 * `character.name`. Every segment (split by `.`) must be a plain identifier (letters,
 * digits and `_`, not starting with a digit), and cannot be `__proto__`, `constructor`
 * or `prototype`. This keeps field names out of SQL injection and prototype pollution.
 */
export class FieldPath {
    static #forbidden = new Set([ '__proto__', 'constructor', 'prototype' ]);
    static #pattern = /^[\p{L}_][\p{L}\p{N}_]*$/u;

    #segments: string[];

    get segments(): string[] {
        return [ ...this.#segments ];
    }

    /**
     * @param raw - The field name to validate.
     * @param maxSegments - The maximum number of segments allowed (no limit by default).
     * @throws {QuerystringError} If the field name is invalid.
     */
    constructor(raw: unknown, maxSegments = Infinity) {
        if (typeof raw !== 'string') {
            throw new QuerystringError('The field name must be a string.');
        }

        const segments = raw.split('.');
        if (segments.length > maxSegments) {
            throw new QuerystringError(
                `The field "${raw}" cannot have more than ${maxSegments} segment(s).`
            );
        }

        for (const segment of segments) {
            if (
                !FieldPath.#pattern.test(segment) ||
                FieldPath.#forbidden.has(segment)
            ) {
                throw new QuerystringError(`The field "${raw}" is not a valid field name.`);
            }
        }

        this.#segments = segments;
    }
}
