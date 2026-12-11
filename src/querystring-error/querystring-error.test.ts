import { ok, strictEqual } from 'node:assert';
import { describe, it } from 'node:test';

import { QuerystringError } from './querystring-error.js';

describe('QuerystringError class', () => {
    it('is an Error with its own name and message', () => {
        const error = new QuerystringError('bad input');
        ok(error instanceof Error);
        ok(error instanceof QuerystringError);
        strictEqual(error.name, 'QuerystringError');
        strictEqual(error.message, 'bad input');
    });

    it('keeps the cause', () => {
        const cause = new SyntaxError('bad json');
        const error = new QuerystringError('bad input', { cause });
        strictEqual(error.cause, cause);
    });
});
