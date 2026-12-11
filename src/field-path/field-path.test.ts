import { deepStrictEqual, throws } from 'node:assert';
import { describe, it } from 'node:test';

import { QuerystringError } from '../querystring-error/index.js';
import { FieldPath } from './field-path.js';

describe('FieldPath class', () => {
    describe('valid fields', () => {
        const cases: [ string, string[] ][] = [
            [ 'name',               [ 'name' ] ],
            [ '_id',                [ '_id' ] ],
            [ 'field_2',            [ 'field_2' ] ],
            [ 'character.name',     [ 'character', 'name' ] ],
            [ 'año',                [ 'año' ] ],
            [ 'descripción.código', [ 'descripción', 'código' ] ],
            [ 'a.b.c',              [ 'a', 'b', 'c' ] ],
        ];

        for (const [ raw, expected ] of cases) {
            it(`accepts "${raw}"`, () => {
                deepStrictEqual(new FieldPath(raw).segments, expected);
            });
        }
    });

    describe('invalid fields', () => {
        const cases: unknown[] = [
            '',
            ' ',
            'a..b',
            '.a',
            'a.',
            '1a',
            'first name',
            'name ',
            'name-x',
            '[name]',
            '"name"',
            `id;WAITFOR/**/DELAY'0:0:5'--`,
            `name = 'x' OR 1=1`,
            'id/**/LIMIT/**/0--',
            '__proto__',
            '__proto__.x',
            'constructor.prototype.x',
            'a.prototype',
            null,
            undefined,
            123,
            {},
        ];

        for (const raw of cases) {
            it(`rejects ${JSON.stringify(raw) ?? String(raw)}`, () => {
                throws(() => new FieldPath(raw), QuerystringError);
            });
        }
    });

    describe('maxSegments', () => {
        it('accepts up to the limit', () => {
            deepStrictEqual(new FieldPath('a', 1).segments, [ 'a' ]);
            deepStrictEqual(new FieldPath('a.b', 2).segments, [ 'a', 'b' ]);
        });

        it('rejects over the limit', () => {
            throws(() => new FieldPath('a.b', 1), QuerystringError);
            throws(() => new FieldPath('a.b.c', 2), QuerystringError);
        });
    });

    it('segments cannot be mutated from outside', () => {
        const path = new FieldPath('a.b');
        path.segments.push('c');
        deepStrictEqual(path.segments, [ 'a', 'b' ]);
    });
});
