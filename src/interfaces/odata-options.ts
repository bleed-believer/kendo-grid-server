import type { FilterColumnParser, ValueParser } from './filter-column-parser.js';
import type { ObjectLiteral } from 'typeorm';

/**
 * The options of `ODataQuery`.
 */
export interface ODataQueryOptions {
    /**
     * Maps the column names of the query (the aliases of its select) to functions that
     * transform the `value` of every filter on that column before it is used.
     */
    parser?: Record<string, ValueParser>;

    /**
     * The column (or columns) of the query that identify a row. When paging, they are
     * appended (ascending) to the requested sorting, so every page is taken from the same
     * order and no row is repeated or skipped between pages. Without it, a page request
     * with no sorting is ordered by the first column (`ORDER BY 1`).
     */
    key?: string | string[];
}

/**
 * The options of `ODataEntity`.
 *
 * @typeParam T - The entity.
 */
export interface ODataEntityOptions<T extends ObjectLiteral> {
    /**
     * Maps the properties of the entity to functions that transform the `value` of every
     * filter on that property before it is used. The properties of a relation are nested:
     * `{ details: { date: v => new Date(v) } }` applies to the filters on `details.date`.
     */
    parser?: FilterColumnParser<T>;

    /**
     * The property (or properties) of the entity that identify a row. When paging, they are
     * appended (ascending) to the requested sorting, so every page is taken from the same
     * order and no row is repeated or skipped between pages. Without it, the primary key is
     * used, and an entity without primary columns (like a view) is ordered by all its
     * columns, in the order they are declared.
     */
    key?: string | string[];
}
