import type { TestContext } from 'node:test';

import { deepStrictEqual, strictEqual, throws } from 'node:assert';
import { after, before, describe, it } from 'node:test';

import { createDataSource, deploySeeds } from './dummy-db/index.js';
import { QuerystringError } from './querystring-error/index.js';
import { ODataEntity } from './odata.entity.js';
import { Event } from './dummy-db/entities/event.entity.js';

const dataSource = createDataSource(':memory:');

function getUrl(params: Record<string, unknown>): string {
    const qs = Object
        .entries(params)
        .map(([ key, value ]) => {
            const text = typeof value === 'string' ? value : JSON.stringify(value);
            return `${key}=${encodeURIComponent(text)}`;
        })
        .join('&');

    return `/events?${qs}`;
}

function assertCleanPrototype(): void {
    const target = {} as Record<string, unknown>;
    strictEqual(target.x, undefined);
    strictEqual(target.pwned, undefined);
    strictEqual(Object.prototype.hasOwnProperty.call(Object.prototype, 'x'), false);
    strictEqual(Object.prototype.hasOwnProperty.call(Object.prototype, 'pwned'), false);
}

/**
 * Spies the queries sent to the database, to read the SQL of the last data query.
 */
function spyQueries(t: TestContext): { lastSelect(): string; } {
    const spy = t.mock.method(dataSource.logger, 'logQuery');
    return {
        lastSelect: () => spy.mock.calls
            .map(x => x.arguments[0] as string)
            .filter(x => x.startsWith('SELECT') && !x.includes('COUNT('))
            .at(-1) ?? ''
    };
}

/**
 * Gets the ids of the first 2 pages of 5 rows. Between both pages the database changes the
 * order of the queries without `ORDER BY` (like a new execution plan could do).
 */
async function getTwoPages(getPage: (skip: number) => Promise<{ id: number; }[]>): Promise<number[]> {
    try {
        await dataSource.query('PRAGMA reverse_unordered_selects = OFF');
        const first = await getPage(0);
        await dataSource.query('PRAGMA reverse_unordered_selects = ON');
        const second = await getPage(5);
        return [ ...first, ...second ].map(x => x.id);
    } finally {
        await dataSource.query('PRAGMA reverse_unordered_selects = OFF');
    }
}

describe('ODataEntity class', () => {
    before(async () => {
        await dataSource.initialize();
        await deploySeeds();
    });

    after(async () => {
        await dataSource.destroy();
    });

    describe('getMany()', () => {
        it('without querystring returns everything', async () => {
            const result = await new ODataEntity(Event, dataSource, { url: '/events' }).getMany({});
            strictEqual(result.total, 2);
            strictEqual(result.data.length, 2);
        });

        it('filters, sorts and pages', async () => {
            const result = await new ODataEntity(Event, dataSource, {
                url: getUrl({
                    $filter: {
                        logic: 'or',
                        filters: [
                            { field: 'title', operator: 'eq', value: 'Meet' },
                            { field: 'title', operator: 'eq', value: 'AKIRA' },
                        ]
                    },
                    $orderby: 'title asc',
                    $top: '1',
                    $skip: '1'
                })
            }).getMany({});

            strictEqual(result.total, 2);
            deepStrictEqual(result.data.map(x => x.title), [ 'Meet' ]);
        });

        it('filters by a relation', async () => {
            const result = await new ODataEntity(Event, dataSource, {
                url: getUrl({
                    $filter: {
                        logic: 'and',
                        filters: [ { field: 'details.description', operator: 'contains', value: 'drawing' } ]
                    }
                })
            }).getMany({});

            deepStrictEqual(result.data.map(x => x.title), [ 'Meet' ]);
        });
    });

    describe('rejects prototype pollution', () => {
        const urls = [
            getUrl({
                $filter: {
                    logic: 'and',
                    filters: [ { field: '__proto__.x', operator: 'eq', value: 'yes' } ]
                }
            }),
            getUrl({
                $filter: {
                    logic: 'and',
                    filters: [ { field: 'constructor.prototype.pwned', operator: 'isnull' } ]
                }
            }),
            getUrl({ $orderby: '__proto__.x asc' }),
            getUrl({ $orderby: 'constructor.prototype.pwned desc' }),
        ];

        for (const url of urls) {
            it(url, () => {
                throws(() => new ODataEntity(Event, dataSource, { url }), QuerystringError);
                assertCleanPrototype();
            });
        }
    });

    describe('paging order', () => {
        const allIds = [ 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 ];
        before(async () => {
            for (let i = 0; i < 8; i++) {
                const event = new Event();
                event.title = 'Same';
                event.description = `Event ${i}`;
                await event.save();
            }
        });

        after(async () => {
            await Event.delete({ title: 'Same' });
        });

        it('without sorting, orders by the primary key', async t => {
            const queries = spyQueries(t);
            const ids = await getTwoPages(async skip => {
                const result = await new ODataEntity(Event, dataSource, {
                    url: getUrl({ $top: '5', $skip: String(skip) })
                }).getMany({});

                return result.data;
            });

            deepStrictEqual(ids, allIds);
            strictEqual(/ORDER BY "Event"\."id" ASC LIMIT 5 OFFSET 5$/.test(queries.lastSelect()), true);
        });

        it('appends the primary key after the sorting', async t => {
            const queries = spyQueries(t);
            const result = await new ODataEntity(Event, dataSource, {
                url: getUrl({ $orderby: 'title desc', $top: '5' })
            }).getMany({});

            deepStrictEqual(result.data.map(x => x.id), [ 3, 4, 5, 6, 7 ]);
            strictEqual(/ORDER BY "Event"\."title" DESC, "Event"\."id" ASC LIMIT 5$/.test(queries.lastSelect()), true);
        });

        it('keeps the direction of a primary key that is already sorted', async () => {
            const fromQuerystring = await new ODataEntity(Event, dataSource, {
                url: getUrl({ $orderby: 'id desc', $top: '3' })
            }).getMany({});

            const fromFindOptions = await new ODataEntity(Event, dataSource, {
                url: getUrl({ $top: '3' })
            }).getMany({ order: { id: 'DESC' } });

            deepStrictEqual(fromQuerystring.data.map(x => x.id), [ 10, 9, 8 ]);
            deepStrictEqual(fromFindOptions.data.map(x => x.id), [ 10, 9, 8 ]);
        });

        it('with relations, keeps the order inside every page', async () => {
            const ids = await getTwoPages(async skip => {
                const result = await new ODataEntity(Event, dataSource, {
                    url: getUrl({ $top: '5', $skip: String(skip) })
                }).getMany({ relations: { details: true } });

                return result.data;
            });

            deepStrictEqual(ids, allIds);
        });

        it('without paging, adds no order', async t => {
            const queries = spyQueries(t);
            const result = await new ODataEntity(Event, dataSource, { url: '/events' }).getMany({});

            strictEqual(result.data.length, 10);
            strictEqual(queries.lastSelect().includes('ORDER BY'), false);
        });
    });
});
