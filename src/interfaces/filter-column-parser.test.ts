import type { ODataEntityOptions, ODataQueryOptions } from './odata-options.js';
import type { FilterColumnParser } from './filter-column-parser.js';

import { describe, it } from 'node:test';

import { EventDetail } from '../dummy-db/entities/event-detail.entity.js';
import { Event } from '../dummy-db/entities/event.entity.js';

interface Row {
    id: number;
    date: Date;
    name: string | null;
    tags: string[];
    meta: { year: number; } | null;
}

/**
 * These checks run in `node --run check`: a `@ts-expect-error` that is not needed fails.
 */
describe('FilterColumnParser type', () => {
    it('takes a function for every value, and nests the relations', () => {
        const row: FilterColumnParser<Row> = {
            id: v => Number(v),
            date: v => new Date(v),
            name: v => v,
            tags: v => v,
            meta: { year: v => Number(v) },
        };

        // A `*-to-many` relation nests the properties of its items
        const event: FilterColumnParser<Event> = {
            title: v => v,
            details: { description: v => v, character: { name: v => v } },
        };

        const detail: FilterColumnParser<EventDetail> = { event: { title: v => v } };
        const empty: FilterColumnParser<Event> = {};
        void [ row, event, detail, empty ];
    });

    it('rejects what is not a property of the entity', () => {
        // @ts-expect-error a `Date` is a value, not a relation
        const date: FilterColumnParser<Row> = { date: { year: (v: any) => v } };

        // @ts-expect-error a relation is not a value
        const relation: FilterColumnParser<Row> = { meta: (v: any) => v };

        // @ts-expect-error not a property
        const missing: FilterColumnParser<Event> = { nope: (v: any) => v };

        // @ts-expect-error methods (like the ones of `BaseEntity`) are not properties
        const method: FilterColumnParser<Event> = { save: (v: any) => v };

        void [ date, relation, missing, method ];
    });

    it('is flat in ODataQueryOptions, and typed by the entity in ODataEntityOptions', () => {
        const query: ODataQueryOptions = { parser: { anyAlias: v => v }, key: 'id' };
        const entity: ODataEntityOptions<Event> = { parser: { details: { description: v => v } } };

        // @ts-expect-error the parser of ODataQuery is not nested
        const nested: ODataQueryOptions = { parser: { details: { description: (v: any) => v } } };

        void [ query, entity, nested ];
    });
});
