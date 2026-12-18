import type { FilterColumnParser } from '../interfaces/index.js';
import type { ParsedQs } from './interfaces/index.js';

import { deepStrictEqual, strictEqual, throws } from 'node:assert';
import { describe, it } from 'node:test';

import { QuerystringError } from '../querystring-error/index.js';
import { QuerystringParser } from './querystring-parser.js';

interface ParseTestOptions {
    skip?: boolean;
    columns?: FilterColumnParser;
}

function buildQuerystringTest(
    url: string,
    callback: (o: QuerystringParser) => void
): void {
    it(`Testing URL "${url}"`, () => {
        const o = new QuerystringParser(url);
        callback(o);
    });
}

function buildRejectTest(qs: string): void {
    it(`rejects QS = "${qs}"`, () => {
        const parser = new QuerystringParser(`path/to/dir?${qs}`);
        throws(() => parser.parse(), QuerystringError);
    });
}

function filterQs(filter: unknown): string {
    return `$filter=${encodeURIComponent(JSON.stringify(filter))}`;
}

function buildParseTest(
    qs: string,
    expected: ParsedQs,
    options?: ParseTestOptions
): void {
    it(`QS = "${qs}"`, { skip: options?.skip }, () => {
        const result = new QuerystringParser(
            `path/to/dir?${qs}`,
            options?.columns
        ).parse();

        deepStrictEqual(result, expected);
    });
}

describe('QuerystringParser class', () => {
    describe('querystring (cleaning the URL)', () => {
        buildQuerystringTest('ja/ja/ja', o => {
            strictEqual(o.querystring, '');
        });

        buildQuerystringTest('ja/ja/ja?$top=10&$skip=0', o => {
            strictEqual(o.querystring, '$top=10&$skip=0');
        });

        buildQuerystringTest('ja/ja/ja?????????$top=10&$skip=0', o => {
            strictEqual(o.querystring, '$top=10&$skip=0');
        });
    });

    describe('parse()', () => {
        buildParseTest(
            `$top=100&$skip=50`,
            { take: 100, skip: 50 }
        );

        buildParseTest(
            `$top=100&$skip=50&$orderby=date%20asc%2Ccred%20desc`,
            {
                take: 100, skip: 50,
                sort: [
                    { field: 'date', dir: 'asc' },
                    { field: 'cred', dir: 'desc' },
                ]
            }
        );

        buildParseTest(
            `$top=100&$skip=50&$orderby=date%20asc%2Ccred%20desc&`
        +   `$filter=%7B%22filters%22%3A%5B%7B%22field%22%3A%22lo`
        +   `cked%22%2C%22operator%22%3A%22lte%22%2C%22value%22%3`
        +   `Afalse%7D%2C%7B%22field%22%3A%22signature%22%2C%22op`
        +   `erator%22%3A%22isnotnull%22%7D%2C%7B%22field%22%3A%2`
        +   `2locale%22%2C%22operator%22%3A%22startswith%22%2C%22`
        +   `value%22%3A%22joder%20'chaval'%22%7D%2C%7B%22field%2`
        +   `2%3A%22date%22%2C%22operator%22%3A%22gte%22%2C%22val`
        +   `ue%22%3A%222010-01-01T03%3A00%3A00.000Z%22%7D%2C%7B%`
        +   `22filters%22%3A%5B%7B%22field%22%3A%22cod%22%2C%22op`
        +   `erator%22%3A%22eq%22%2C%22value%22%3A555%7D%2C%7B%22`
        +   `field%22%3A%22cod%22%2C%22operator%22%3A%22eq%22%2C%`
        +   `22value%22%3A666%7D%2C%7B%22field%22%3A%22cod%22%2C%`
        +   `22operator%22%3A%22eq%22%2C%22value%22%3A777%7D%5D%2`
        +   `C%22logic%22%3A%22or%22%7D%5D%2C%22logic%22%3A%22and`
        +   `%22%7D`
        ,
            {
                take: 100, skip: 50,
                sort: [
                    { field: 'date', dir: 'asc' },
                    { field: 'cred', dir: 'desc' },
                ],
                filter: {
                    filters: [
                        { field: 'locked',      operator: 'lte',        value: false },
                        { field: 'signature',   operator: 'isnotnull' },
                        { field: 'locale',      operator: 'startswith', value: "joder 'chaval'" },
                        { field: 'date',        operator: 'gte',        value: new Date('2010-01-01T03:00:00.000Z') },
                        {
                            filters: [
                                { field: 'cod', operator: 'eq', value: 555 },
                                { field: 'cod', operator: 'eq', value: 666 },
                                { field: 'cod', operator: 'eq', value: 777 },
                            ],
                            logic: 'or'
                        }
                    ],
                    logic: 'and'
                }
            },
            {
                columns: {
                    date: v => typeof v === 'string'
                        ?   new Date(v)
                        :   v
                }
            }
        );
    });

    describe('parse() with nested parsers', () => {
        const filter = (field: string) => ({
            logic: 'and',
            filters: [ { field, operator: 'eq', value: 'x' } ]
        });

        const columns: FilterColumnParser = {
            date: v => `date:${v}`,
            details: { date: v => `details.date:${v}` }
        };

        it('uses the parser of a nested field', () => {
            const result = new QuerystringParser(`path?${filterQs(filter('details.date'))}`, columns).parse();
            deepStrictEqual(result.filter?.filters, [ { field: 'details.date', operator: 'eq', value: 'details.date:x' } ]);
        });

        it('uses the parser of a field with 1 segment', () => {
            const result = new QuerystringParser(`path?${filterQs(filter('date'))}`, columns).parse();
            deepStrictEqual(result.filter?.filters, [ { field: 'date', operator: 'eq', value: 'date:x' } ]);
        });

        for (const field of [ 'details', 'date.year', 'details.date.year', 'details.other', 'toString', 'details.toString' ]) {
            it(`does not use any parser for "${field}"`, () => {
                const result = new QuerystringParser(`path?${filterQs(filter(field))}`, columns).parse();
                deepStrictEqual(result.filter?.filters, [ { field, operator: 'eq', value: 'x' } ]);
            });
        }
    });

    describe('parse() with valid unicode fields', () => {
        buildParseTest(
            `$orderby=a%C3%B1o%20desc&${filterQs({
                logic: 'and',
                filters: [ { field: 'detalle.descripción', operator: 'eq', value: 1 } ]
            })}`,
            {
                sort: [ { field: 'año', dir: 'desc' } ],
                filter: {
                    logic: 'and',
                    filters: [ { field: 'detalle.descripción', operator: 'eq', value: 1 } ]
                }
            }
        );

        buildParseTest(`$top=0&$skip=0`, { take: 0, skip: 0 });
    });

    describe('parse() rejects invalid sort fields', () => {
        buildRejectTest(`$orderby=${encodeURIComponent(`id;WAITFOR/**/DELAY'0:0:5'--`)}%20asc`);
        buildRejectTest(`$orderby=id/**/LIMIT/**/0--%20asc`);
        buildRejectTest(`$orderby=__proto__.x%20asc`);
        buildRejectTest(`$orderby=constructor.prototype.x%20desc`);
        buildRejectTest(`$orderby=a..b%20asc`);
        buildRejectTest(`$orderby=%20asc`);
        buildRejectTest(`$orderby=name%20sideways`);
    });

    describe('parse() rejects invalid filter fields', () => {
        const payloads = [
            `name = 'nobody' OR 1=1 OR CTE.name`,
            `id = 1 AND (SELECT title FROM Event LIMIT 1) = 'Meet' AND CTE.id`,
            `id;WAITFOR/**/DELAY'0:0:5'--`,
            '__proto__.x',
            'constructor.prototype.x',
            '1a',
            '',
        ];

        for (const field of payloads) {
            buildRejectTest(filterQs({
                logic: 'and',
                filters: [ { field, operator: 'isnull' } ]
            }));
        }

        // Nested inside a composite filter
        buildRejectTest(filterQs({
            logic: 'and',
            filters: [
                { field: 'name', operator: 'eq', value: 'x' },
                {
                    logic: 'or',
                    filters: [ { field: '__proto__.x', operator: 'eq', value: 'y' } ]
                }
            ]
        }));
    });

    describe('parse() rejects malformed filters', () => {
        buildRejectTest(`$filter=%E0%A4%A`);
        buildRejectTest(`$filter=${encodeURIComponent('{bad json')}`);
        buildRejectTest(filterQs(null));
        buildRejectTest(filterQs(123));
        buildRejectTest(filterQs('text'));
        buildRejectTest(filterQs([]));
        buildRejectTest(filterQs({ field: 'name', operator: 'eq', value: 1 }));
        buildRejectTest(filterQs({ logic: 'xor', filters: [] }));
        buildRejectTest(filterQs({ logic: 'and', filters: [ null ] }));
        buildRejectTest(filterQs({ logic: 'and', filters: [ 5 ] }));
        buildRejectTest(filterQs({ logic: 'and', filters: [ { field: 'name' } ] }));
    });

    describe('parse() rejects malformed sorting', () => {
        buildRejectTest(`$orderby=%E0%A4%A`);
    });

    describe('parse() rejects negative paging', () => {
        buildRejectTest(`$top=-1`);
        buildRejectTest(`$skip=-5`);
    });
});
