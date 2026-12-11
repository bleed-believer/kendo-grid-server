import { after, before, describe, it } from 'node:test';
import { ok, strictEqual } from 'node:assert';
import { rm } from 'node:fs/promises';

import { createDataSource, deploySeeds } from '../dummy-db/index.js';
import { FilterBuilder } from './filter-builder.old.js';
import { Event } from '../dummy-db/entities/event.entity.js';

const database = './filter-builder.old.test.db';
const dataSource = createDataSource(database);

describe('FilterBuilder class (old)', () => {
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
});
