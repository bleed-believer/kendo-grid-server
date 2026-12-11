import type { CompositeFilterDescriptor } from '@progress/kendo-data-query';

import { deepStrictEqual, ok, strictEqual, throws } from 'node:assert';
import { after, before, describe, it } from 'node:test';
import { rm } from 'node:fs/promises';

import { createDataSource, deploySeeds } from '../dummy-db/index.js';
import { QuerystringError } from '../querystring-error/index.js';
import { FilterBuilder } from './filter-builder.js';
import { Event } from '../dummy-db/entities/event.entity.js';

const database = './filter-builder.test.db';
const dataSource = createDataSource(database);

describe('FilterBuilder class', () => {
    before(async () => {
        await dataSource.initialize();
        await deploySeeds();
    });

    after(async () => {
        await dataSource.destroy();
        await rm(database);
    });

    it('getMany()', async () => {
        const target = new FilterBuilder({
            logic: 'and',
            filters: [
                {
                    field: 'character.name',
                    operator: 'startswith',
                    value: 'Ste'
                }
            ]
        });

        const qb = target.append(Event
            .createQueryBuilder('Event')
            .select([
                'Event',
                'Detail',
                'Character',
            ])
            .innerJoin('Event.details', 'Detail')
            .innerJoin('Detail.character', 'Character')
        );

        const result = await qb.getMany();
        strictEqual(result.length, 2);
        strictEqual(
            result
                .map(x => x.details?.length ?? 0)
                .reduce((prev, curr) => prev + curr, 0),
            2
        );

        const names = result
            .map(e => (e.details ?? [])
                .map(d => d.character?.name ?? '')
            )
            .flat(1);

        ok(names.some(x => x.match(/stella/gi)));
        ok(!names.some(x => x.match(/emily/gi)));
    });

    it('getRawMany()', async () => {
        const target = new FilterBuilder({
            logic: 'and',
            filters: [
                {
                    field: 'name',
                    operator: 'startswith',
                    value: 'Ste'
                }
            ]
        }, 'CTE');

        const baseQb = Event
            .createQueryBuilder('Event')
            .select([
                'Event.title        AS [title]',
                'Event.description  AS [description]',
                'Character.name     AS [name]',
                'Detail.description AS [description]',
            ])
            .innerJoin('Event.details', 'Detail')
            .innerJoin('Detail.character', 'Character');

        const qb = target.append(dataSource
            .createQueryBuilder()
            .from(`(${baseQb.getQuery()})`, 'CTE')
            .setParameters(baseQb.getParameters())
            .select('CTE.*')
        );

        const result = await qb.getRawMany();
        strictEqual(result.length, 2);

        const names = result.map(x => x?.['name'] as string);
        ok(names.some(x => x.match(/stella/gi)));
        ok(!names.some(x => x.match(/emily/gi)));
    });

    describe('rejects invalid fields before reaching the database', () => {
        const getEventQuery = () => Event
            .createQueryBuilder('Event')
            .innerJoin('Event.details', 'Detail')
            .innerJoin('Detail.character', 'Character');

        const getCteQuery = () => dataSource
            .createQueryBuilder()
            .from(`(${Event.createQueryBuilder('Event').getQuery()})`, 'CTE')
            .select('CTE.*');

        const filters: CompositeFilterDescriptor[] = [
            {
                logic: 'and',
                filters: [ { field: `name = 'nobody' OR 1=1 OR CTE.name`, operator: 'isnull' } ]
            },
            {
                logic: 'and',
                filters: [ {
                    field: `id = 1 AND (SELECT title FROM Event LIMIT 1) = 'Meet' AND CTE.id`,
                    operator: 'isnull'
                } ]
            },
            {
                logic: 'or',
                filters: [
                    { field: 'title', operator: 'eq', value: 'Meet' },
                    {
                        logic: 'and',
                        filters: [ { field: `id;DROP TABLE Event--`, operator: 'eq', value: 1 } ]
                    }
                ]
            },
        ];

        for (const filter of filters) {
            const json = JSON.stringify(filter);
            it(`with CTE alias: ${json}`, () => {
                throws(() => new FilterBuilder(filter, 'CTE').append(getCteQuery()), QuerystringError);
            });

            it(`without CTE alias: ${json}`, () => {
                throws(() => new FilterBuilder(filter).append(getEventQuery()), QuerystringError);
            });
        }

        it('a relation that is not joined', () => {
            const target = new FilterBuilder({
                logic: 'and',
                filters: [ { field: 'unknown.name', operator: 'isnull' } ]
            });

            throws(() => target.append(getEventQuery()), QuerystringError);
        });

        it('an invalid operator', () => {
            const target = new FilterBuilder({
                logic: 'and',
                filters: [ { field: 'title', operator: 'like' } ]
            });

            throws(() => target.append(getEventQuery()), QuerystringError);
        });
    });

    it('parameter keys do not depend on the field name', () => {
        const target = new FilterBuilder({
            logic: 'and',
            filters: [
                { field: 'title', operator: 'eq', value: 'Meet' },
                { field: 'character.name', operator: 'startswith', value: 'Ste' },
            ]
        });

        const qb = target.append(Event
            .createQueryBuilder('Event')
            .innerJoin('Event.details', 'Detail')
            .innerJoin('Detail.character', 'Character')
        );

        deepStrictEqual(qb.getParameters(), { filterKey1: 'Meet', filterKey2: 'Ste%' });
    });
});
