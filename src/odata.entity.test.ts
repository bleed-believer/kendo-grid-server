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
});
