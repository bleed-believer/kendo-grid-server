import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import type { GridView, ExpressRequest, ODataQueryOptions } from './interfaces/index.js';
import type { ParsedQs } from './querystring-parser/index.js';

import { QuerystringParser } from './querystring-parser/querystring-parser.js';
import { FilterBuilder } from './filter-builder/index.js';
import { FieldPath } from './field-path/index.js';

/**
 * A class that serves as a bridge between the frontend requests and the TypeORM backend,
 * facilitating data querying, sorting, filtering, and pagination based on the parameters
 * received from an Express request. It leverages the QuerystringParser for parsing the
 * request URL into a structured format and uses FilterBuilder to apply filtering logic
 * directly on the SQL query built with TypeORM's SelectQueryBuilder.
 *
 * @typeParam T - The entity type that this OData instance will manage, extending TypeORM's
 * ObjectLiteral, which allows for any object shape that can be managed by TypeORM.
 */
export class ODataQuery<T extends ObjectLiteral> {
    #query: SelectQueryBuilder<T>;
    #parsedQs: ParsedQs;
    #key: string[];

    /**
     * Initializes a new instance of the OData class with a TypeORM query builder, the
     * Express request object, and optional settings.
     * 
     * @param query - The TypeORM SelectQueryBuilder instance used to build and execute
     * database queries for the specified entity.
     * @param request - The Express request object, containing the URL from which query
     * string parameters are parsed.
     * @param options - Optional settings:
     * - `parser`: maps the column names of the query (the aliases of its select) to
     *   functions that transform the `value` of every filter on that column before it is
     *   used. It is a flat object: `{ date: v => new Date(v) }`.
     * - `key`: the column (or columns) of the query that identify a row. When paging, they
     *   are appended (ascending) to the requested sorting, so every page is taken from the
     *   same order and no row is repeated or skipped between pages. Without it, a page
     *   request with no sorting is ordered by the first column (`ORDER BY 1`).
     * @throws {QuerystringError} If the querystring of the request is invalid.
     * @throws {TypeError} If a key is not a valid column name.
     */
    constructor(
        query: SelectQueryBuilder<T>,
        request: ExpressRequest,
        options?: ODataQueryOptions
    ) {
        const key = options?.key;
        this.#key = (Array.isArray(key) ? key : key != null ? [ key ] : [])
            .map(field => {
                try {
                    const [ name ] = new FieldPath(field, 1).segments;
                    return name;
                } catch (err) {
                    throw new TypeError(`The key "${field}" is not a valid column name.`, { cause: err });
                }
            });

        this.#query = query;
        this.#parsedQs = new QuerystringParser(
            request.url,
            options?.parser
        ).parse();
    }

    /**
     * Retrieves many entities as raw data based on the parsed query string parameters.
     * This method is particularly useful for complex queries that involve operations
     * beyond simple CRUD, such as aggregations or transformations directly on the database.
     * It returns the data in a grid view format along with the total count of records.
     * 
     * @typeParam O - An optional generic parameter specifying the shape of the raw data
     * to be returned. Defaults to the entity type T if not specified.
     * @returns A Promise resolving to a GridView object containing the raw queried data and
     * total record count.
     * @throws {QuerystringError} If a filter or sort field is not a column of the query.
     */
    async getRawMany<O extends Record<string, any> = T>(): Promise<GridView<O>> {
        const { take, skip, sort, filter } = this.#parsedQs;
        const connection = this.#query.connection;

        // Validated and escaped before running anything
        const orderBy = (sort ?? []).map(({ field, dir }) => {
            const [ name ] = new FieldPath(field, 1).segments;
            return {
                name,
                sort: `CTE.${connection.driver.escape(name)}`,
                order: dir?.toUpperCase() as 'ASC' | 'DESC' | undefined
            };
        });

        // Paging needs a total order: otherwise the database may return the rows in a
        // different order on every page, repeating some rows and skipping others
        if (take || skip) {
            for (const name of this.#key) {
                if (!orderBy.some(x => x.name === name)) {
                    orderBy.push({ name, sort: `CTE.${connection.driver.escape(name)}`, order: 'ASC' });
                }
            }

            if (orderBy.length === 0) {
                orderBy.push({ name: '1', sort: '1', order: 'ASC' });
            }
        }

        let selectQuery = connection
            .createQueryBuilder()
            .from(`(${this.#query.getQuery()})`, 'CTE');

        if (filter) {
            selectQuery = new FilterBuilder(filter, 'CTE').append(selectQuery);
        }

        selectQuery = selectQuery
            .setParameters(this.#query.getParameters());

        const [ rawQuery, rawParam ] = selectQuery.getQueryAndParameters();
        const queryRunner = connection.createQueryRunner('slave');
        let total: number;
        try {
            // A derived table instead of a `WITH`: it works on every database (MySQL 5.7
            // has no CTEs), and the alias is required by MySQL and SQL Server
            const [ row ] = await queryRunner.query(
                /* sql */ `SELECT COUNT(*) AS total FROM (${rawQuery}) CTE2`,
                rawParam
            ) as { total: number | string; }[];

            // Some drivers return COUNT(*) as a string (e.g. `bigint` in PostgreSQL)
            total = Number(row.total);
        } finally {
            await queryRunner.release();
        }

        for (const { sort, order } of orderBy) {
            selectQuery = selectQuery.addOrderBy(sort, order);
        }

        if (take) {
            selectQuery = selectQuery.limit(take);
        }

        if (skip) {
            selectQuery = selectQuery.offset(skip);
        }

        const data = await selectQuery.getRawMany();
        return { data, total };
    }
}