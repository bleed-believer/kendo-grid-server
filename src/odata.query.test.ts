import type { TestContext } from 'node:test';
import type { QueryRunner } from 'typeorm';

import { deepStrictEqual, rejects, strictEqual, throws } from 'node:assert';
import { after, before, describe, it } from 'node:test';

import { createDataSource, deploySeeds } from './dummy-db/index.js';
import { QuerystringError } from './querystring-error/index.js';
import { ODataQuery } from './odata.query.js';
import { Event } from './dummy-db/entities/event.entity.js';

const dataSource = createDataSource(':memory:');

function getEventQuery() {
    return Event
        .createQueryBuilder('Event')
        .select('Event.id', 'id')
        .addSelect('Event.title', 'title');
}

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

/**
 * Counts the query runners created by the data source, and how many of them were released.
 */
function spyQueryRunners(t: TestContext): { created: number; released: number; } {
    const createQueryRunner = dataSource.createQueryRunner.bind(dataSource);
    const counter = { created: 0, released: 0 };
    const spied = new WeakSet<QueryRunner>();
    t.mock.method(dataSource, 'createQueryRunner', (...args: Parameters<typeof createQueryRunner>): QueryRunner => {
        // SQLite drivers return the same query runner every time: spy it only once
        const queryRunner = createQueryRunner(...args);
        if (!spied.has(queryRunner)) {
            spied.add(queryRunner);
            t.mock.method(queryRunner, 'release', async function (this: QueryRunner) {
                counter.released++;
                return Object.getPrototypeOf(queryRunner).release.call(this);
            });
        }

        counter.created++;
        return queryRunner;
    });

    return counter;
}

/**
 * Spies the queries sent to the database, to read the SQL of the last data query.
 */
function spyQueries(t: TestContext): { lastSelect(): string; } {
    const spy = t.mock.method(dataSource.logger, 'logQuery');
    return {
        lastSelect: () => spy.mock.calls
            .map(x => x.arguments[0] as string)
            .filter(x => x.startsWith('SELECT') && !x.includes('COUNT(*)'))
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

describe('ODataQuery class', () => {
    before(async () => {
        await dataSource.initialize();
        await deploySeeds();
    });

    after(async () => {
        await dataSource.destroy();
    });

    describe('getRawMany()', () => {
        it('without querystring returns everything', async () => {
            const result = await new ODataQuery(getEventQuery(), { url: '/events' }).getRawMany();
            strictEqual(result.total, 2);
            strictEqual(result.data.length, 2);
        });

        it('filters', async () => {
            const result = await new ODataQuery(getEventQuery(), {
                url: getUrl({
                    $filter: {
                        logic: 'and',
                        filters: [ { field: 'title', operator: 'eq', value: 'Meet' } ]
                    }
                })
            }).getRawMany();

            deepStrictEqual(result, { total: 1, data: [ { id: 1, title: 'Meet' } ] });
        });

        it('transforms the filter values with a parser of the aliases', async () => {
            const query = Event
                .createQueryBuilder('Event')
                .select('Event.id', 'id')
                .addSelect('Event.title', 'name');

            const result = await new ODataQuery(query, {
                url: getUrl({
                    $filter: {
                        logic: 'and',
                        filters: [ { field: 'name', operator: 'eq', value: 'akira' } ]
                    }
                })
            }, {
                parser: { name: v => String(v).toUpperCase() }
            }).getRawMany();

            deepStrictEqual(result, { total: 1, data: [ { id: 2, name: 'AKIRA' } ] });
        });

        it('sorts and pages', async () => {
            const result = await new ODataQuery(getEventQuery(), {
                url: getUrl({ $orderby: 'id desc', $top: '1' })
            }).getRawMany();

            deepStrictEqual(result, { total: 2, data: [ { id: 2, title: 'AKIRA' } ] });

            const next = await new ODataQuery(getEventQuery(), {
                url: getUrl({ $orderby: 'title asc', $top: '1', $skip: '1' })
            }).getRawMany();

            deepStrictEqual(next, { total: 2, data: [ { id: 1, title: 'Meet' } ] });
        });
    });

    describe('rejects invalid fields', () => {
        const urls = [
            getUrl({
                $filter: {
                    logic: 'and',
                    filters: [ { field: `name = 'nobody' OR 1=1 OR CTE.name`, operator: 'isnull' } ]
                }
            }),
            getUrl({
                $filter: {
                    logic: 'and',
                    filters: [ {
                        field: `id = 1 AND (SELECT title FROM Event LIMIT 1) = 'Meet' AND CTE.id`,
                        operator: 'isnull'
                    } ]
                }
            }),
            `/events?$orderby=id/**/LIMIT/**/0--%20asc`,
            getUrl({ $orderby: `id;WAITFOR/**/DELAY'0:0:5'-- asc` }),
        ];

        for (const url of urls) {
            it(url, () => {
                throws(() => new ODataQuery(getEventQuery(), { url }), QuerystringError);
            });
        }

        it('sort field with a relation, before running any query', async t => {
            const counter = spyQueryRunners(t);
            const odata = new ODataQuery(getEventQuery(), { url: getUrl({ $orderby: 'details.id asc' }) });
            await rejects(odata.getRawMany(), QuerystringError);
            strictEqual(counter.created, 0);
        });

        it('filter field with a relation, before running any query', async t => {
            const counter = spyQueryRunners(t);
            const odata = new ODataQuery(getEventQuery(), {
                url: getUrl({
                    $filter: {
                        logic: 'and',
                        filters: [ { field: 'details.id', operator: 'eq', value: 1 } ]
                    }
                })
            });

            await rejects(odata.getRawMany(), QuerystringError);
            strictEqual(counter.created, 0);
        });
    });

    describe('count query', () => {
        it('is portable SQL, and its total is always a number', async t => {
            const counts: string[] = [];
            const createQueryRunner = dataSource.createQueryRunner.bind(dataSource);
            t.mock.method(dataSource, 'createQueryRunner', (...args: Parameters<typeof createQueryRunner>): QueryRunner => {
                const queryRunner = createQueryRunner(...args);
                const query = Object.getPrototypeOf(queryRunner).query as QueryRunner['query'];
                t.mock.method(queryRunner, 'query', async function (this: QueryRunner, ...args: Parameters<QueryRunner['query']>) {
                    const [ sql, params ] = args;
                    if (!sql.includes('COUNT(*)')) {
                        return query.apply(this, args);
                    }

                    // Like the drivers that return COUNT(*) as a string (e.g. PostgreSQL)
                    counts.push(sql);
                    const [ row ] = await query.call(this, sql, params);
                    return [ { total: String(row.total) } ];
                });

                return queryRunner;
            });

            const result = await new ODataQuery(getEventQuery(), {
                url: getUrl({
                    $filter: {
                        logic: 'and',
                        filters: [ { field: 'title', operator: 'eq', value: 'Meet' } ]
                    }
                })
            }).getRawMany();

            deepStrictEqual(result, { total: 1, data: [ { id: 1, title: 'Meet' } ] });
            strictEqual(counts.length, 1);
            strictEqual(/^SELECT COUNT\(\*\) AS total FROM \(.+\) CTE2$/s.test(counts[0]), true);
            strictEqual(/--|\bWITH\b|;/i.test(counts[0]), false);
        });
    });

    describe('query runners', () => {
        it('are released', async t => {
            const counter = spyQueryRunners(t);
            await new ODataQuery(getEventQuery(), { url: '/events' }).getRawMany();
            strictEqual(counter.created > 0, true);
            strictEqual(counter.released, counter.created);
        });

        it('are released when the count query fails', async t => {
            const counter = spyQueryRunners(t);
            const query = dataSource
                .createQueryBuilder()
                .select('Missing.id', 'id')
                .from('MissingTable', 'Missing');

            await rejects(new ODataQuery(query, { url: '/events' }).getRawMany());
            strictEqual(counter.created, 1);
            strictEqual(counter.released, 1);
        });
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

        it('without sorting, orders by the first column', async t => {
            const queries = spyQueries(t);
            const ids = await getTwoPages(async skip => {
                const result = await new ODataQuery(getEventQuery(), {
                    url: getUrl({ $top: '5', $skip: String(skip) })
                }).getRawMany<{ id: number; }>();

                return result.data;
            });

            deepStrictEqual(ids, allIds);
            strictEqual(/ORDER BY 1 ASC LIMIT 5 OFFSET 5$/.test(queries.lastSelect()), true);
        });

        it('without sorting, orders by the key', async t => {
            const queries = spyQueries(t);
            const ids = await getTwoPages(async skip => {
                const result = await new ODataQuery(getEventQuery(), {
                    url: getUrl({ $top: '5', $skip: String(skip) })
                }, { key: 'id' }).getRawMany<{ id: number; }>();

                return result.data;
            });

            deepStrictEqual(ids, allIds);
            strictEqual(/ORDER BY CTE\."id" ASC LIMIT 5 OFFSET 5$/.test(queries.lastSelect()), true);
        });

        it('appends the key after the sorting', async t => {
            const queries = spyQueries(t);
            const result = await new ODataQuery(getEventQuery(), {
                url: getUrl({ $orderby: 'title desc', $top: '5' })
            }, { key: [ 'id' ] }).getRawMany<{ id: number; }>();

            deepStrictEqual(result.data.map(x => x.id), [ 3, 4, 5, 6, 7 ]);
            strictEqual(/ORDER BY CTE\."title" DESC, CTE\."id" ASC LIMIT 5$/.test(queries.lastSelect()), true);
        });

        it('keeps the direction of a key that is already sorted', async t => {
            const queries = spyQueries(t);
            const result = await new ODataQuery(getEventQuery(), {
                url: getUrl({ $orderby: 'id desc', $skip: '7' })
            }, { key: 'id' }).getRawMany<{ id: number; }>();

            deepStrictEqual(result.data.map(x => x.id), [ 3, 2, 1 ]);
            strictEqual(/ORDER BY CTE\."id" DESC LIMIT -1 OFFSET 7$/.test(queries.lastSelect()), true);
        });

        it('without paging, adds no order', async t => {
            const queries = spyQueries(t);
            const result = await new ODataQuery(getEventQuery(), { url: '/events' }, { key: 'id' }).getRawMany();

            strictEqual(result.data.length, 10);
            strictEqual(queries.lastSelect().includes('ORDER BY'), false);
        });

        it('rejects an invalid key', () => {
            throws(
                () => new ODataQuery(getEventQuery(), { url: '/events' }, { key: 'id; DROP TABLE Event' }),
                TypeError
            );
            throws(
                () => new ODataQuery(getEventQuery(), { url: '/events' }, { key: [ 'id', 'Event.id' ] }),
                TypeError
            );
        });
    });
});
