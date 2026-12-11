import { after, before, describe, it } from 'node:test';
import { strictEqual, throws } from 'node:assert';

import { QuerystringError } from '../querystring-error/index.js';
import { FieldResolver } from './filter-builder.field-resolver.js';
import { createDataSource } from '../dummy-db/index.js';
import { Event } from '../dummy-db/entities/event.entity.js';

const dataSource = createDataSource(':memory:');
const payloads = [
    `name = 'nobody' OR 1=1 OR CTE.name`,
    `id = 1 AND (SELECT title FROM Event LIMIT 1) = 'Meet' AND CTE.id`,
    `id;WAITFOR/**/DELAY'0:0:5'--`,
    'name"',
    '__proto__',
    '',
];

describe('FieldResolver class', () => {
    before(async () => {
        await dataSource.initialize();
    });

    after(async () => {
        await dataSource.destroy();
    });

    describe('with CTE alias', () => {
        const getResolver = () => new FieldResolver(
            dataSource.createQueryBuilder().from('(SELECT 1 AS name)', 'CTE'),
            'CTE'
        );

        it('escapes the field with the driver', () => {
            strictEqual(getResolver().resolve('name'), 'CTE."name"');
            strictEqual(getResolver().resolve('año'), 'CTE."año"');
        });

        it('rejects more than 1 segment', () => {
            throws(() => getResolver().resolve('character.name'), QuerystringError);
        });

        for (const payload of payloads) {
            it(`rejects ${JSON.stringify(payload)}`, () => {
                throws(() => getResolver().resolve(payload), QuerystringError);
            });
        }
    });

    describe('without CTE alias', () => {
        const getResolver = () => new FieldResolver(Event
            .createQueryBuilder('Event')
            .innerJoin('Event.details', 'Detail')
            .innerJoin('Detail.character', 'Character')
        );

        it('resolves a field of the main alias', () => {
            strictEqual(getResolver().resolve('title'), 'Event.title');
        });

        it('resolves a field of a joined relation', () => {
            strictEqual(getResolver().resolve('character.name'), 'Character.name');
            strictEqual(getResolver().resolve('details.description'), 'Detail.description');
        });

        it('rejects a relation that is not joined', () => {
            throws(() => getResolver().resolve('unknown.name'), QuerystringError);
        });

        it('rejects more than 2 segments', () => {
            throws(() => getResolver().resolve('details.character.name'), QuerystringError);
        });

        for (const payload of payloads) {
            it(`rejects ${JSON.stringify(payload)}`, () => {
                throws(() => getResolver().resolve(payload), QuerystringError);
            });
        }
    });
});
