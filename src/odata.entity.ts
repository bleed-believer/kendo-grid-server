import type { DataSource, EntityMetadata, FindManyOptions, ObjectLiteral, Repository, SelectQueryBuilder } from 'typeorm';
import type { CompositeFilterDescriptor, FilterDescriptor } from '@progress/kendo-data-query';
import type { GridView, ExpressRequest, ODataEntityOptions } from './interfaces/index.js';
import type { ParsedQs } from './querystring-parser/index.js';

import { And, Equal, IsNull, LessThan, LessThanOrEqual, Like, MoreThan, MoreThanOrEqual, Not, Or } from 'typeorm';
import { isCompositeFilterDescriptor } from '@progress/kendo-data-query';

import { QuerystringParser } from './querystring-parser/index.js';
import { ObjectMutator } from './tool/object-mutator.js';
import { switchFn } from './tool/switch-fn.js';

/**
 * A class designed to handle querying, filtering, and sorting of entities managed by TypeORM
 * based on the parameters received from an Express request. It utilizes QuerystringParser for 
 * parsing the request URL and applies complex filtering logic directly on the SQL query built 
 * with TypeORM's SelectQueryBuilder.
 * 
 * @typeParam T - The entity type that this ODataEntity instance will manage, extending TypeORM's
 * ObjectLiteral, which allows for any object shape that can be managed by TypeORM.
 */
export class ODataEntity<T extends ObjectLiteral> {
    #queryBuilder: SelectQueryBuilder<T>;
    #parsedQs: ParsedQs;
    #key: string[];

    /**
     * Initializes a new instance of the ODataEntity class with an entity constructor, 
     * a TypeORM DataSource, and the Express request object.
     * 
     * @param entity - The constructor of the entity that this instance will manage.
     * @param dataSource - The TypeORM DataSource instance used to retrieve the repository
     * of the specified entity.
     * @param request - The Express request object, containing the URL from which query
     * string parameters are parsed.
     * @param options - Optional settings:
     * - `parser`: maps property names of the entity to functions that transform
     *   the `value` of every filter on that property before it is used. The properties of a
     *   relation are nested: `{ details: { date: v => new Date(v) } }` applies to the
     *   filters on `details.date`.
     * - `key`: the property (or properties) of the entity that identify a row. When paging,
     *   they are appended (ascending) to the requested sorting, so every page is taken from
     *   the same order and no row is repeated or skipped between pages. Without it, the
     *   primary key is used, and an entity without primary columns (like a view) is ordered
     *   by all its columns, in the order they are declared.
     * @throws {QuerystringError} If the querystring of the request is invalid.
     * @throws {TypeError} If a key is not a column of the entity.
     */
    constructor(
        entity: { new(): T },
        dataSource: DataSource,
        request: ExpressRequest,
        options?: ODataEntityOptions<T>
    ) {
        const repository: Repository<T> = dataSource.getRepository(entity);
        this.#key = this.#resolveKey(repository.metadata, options?.key);
        this.#queryBuilder = repository.createQueryBuilder();
        this.#parsedQs = new QuerystringParser(
            request.url,
            options?.parser
        ).parse();
    }

    /**
     * Applies filtering logic to the query based on the parsed query string parameters.
     * This method is recursive and handles composite filters.
     * 
     * @param mutatorOptions - An instance of ObjectMutator that allows manipulation of
     * FindManyOptions.
     * @param composite - The composite filter descriptor containing the filter criteria.
     */
    #applyFilter(
        mutatorOptions: ObjectMutator<FindManyOptions<T>>,
        composite: CompositeFilterDescriptor
    ): void {
        composite.filters.forEach((x: any) => {
            if (isCompositeFilterDescriptor(x)) {
                this.#applyFilter(mutatorOptions, x);
            } else if (x) {
                const { field, value, operator } = x as FilterDescriptor;
                if (typeof field !== 'string') { return; }
                const currValue = switchFn(operator as string, undefined,
                    [ 'eq',             Equal(value)                  ],
                    [ 'neq',            Not(value)                    ],
                    [ 'isnull',         IsNull()                      ],
                    [ 'isnotnull',      Not(IsNull())                 ],
                    [ 'lt',             LessThan(value)               ],
                    [ 'lte',            LessThanOrEqual(value)        ],
                    [ 'gt',             MoreThan(value)               ],
                    [ 'gte',            MoreThanOrEqual(value)        ],
                    [ 'startswith',     Like(`${value ?? ''}%`)       ],
                    [ 'endswith',       Like(`%${value ?? ''}`)       ],
                    [ 'contains',       Like(`%${value ?? ''}%`)      ],
                    [ 'doesnotcontain', Not(Like(`%${value ?? ''}%`)) ],
                    [ 'isempty',        Equal('')                     ],
                    [ 'isnotempty',     Not(Equal(''))                ],
                );

                const whereField = `where.${field}`;
                if (currValue) {
                    const prevValue = mutatorOptions.get(whereField);
                    if (prevValue) {
                        const operatorFn = composite.logic === 'and' ? And : Or;
                        mutatorOptions.set(whereField, operatorFn(prevValue, currValue));

                    } else {
                        mutatorOptions.set(whereField, currValue);

                    }
                }
            }
        });
    }

    /**
     * Gets the property paths that give the rows a total order: the given key, or else the
     * primary key, or else (an entity without primary columns, like a view) every column in
     * the order they are declared.
     *
     * @param metadata - The metadata of the entity.
     * @param key - The property (or properties) given by the caller, if any.
     * @throws {TypeError} If a key is not a column of the entity.
     */
    #resolveKey(metadata: EntityMetadata, key?: string | string[]): string[] {
        const columns = metadata.columns.filter(x => !x.relationMetadata && !x.isVirtualProperty);
        const fields = Array.isArray(key) ? key : key != null ? [ key ] : [];
        if (fields.length > 0) {
            return fields.map(field => {
                const column = columns.find(x => x.propertyPath === field);
                if (!column) {
                    throw new TypeError(`The key "${field}" is not a column of the entity "${metadata.name}".`);
                }

                return column.propertyPath;
            });
        }

        return (metadata.primaryColumns.length > 0 ? metadata.primaryColumns : columns)
            .map(x => x.propertyPath);
    }

    /**
     * Appends the key (ascending) to the sorting, unless it is already sorted. Paging needs a
     * total order: otherwise the database may return the rows in a different order on every
     * page, repeating some rows and skipping others.
     *
     * @param mutatorOptions - An instance of ObjectMutator that allows manipulation of
     * FindManyOptions.
     */
    #appendKey(mutatorOptions: ObjectMutator<FindManyOptions<T>>): void {
        for (const propertyPath of this.#key) {
            const orderField = `order.${propertyPath}`;
            if (mutatorOptions.get(orderField) === undefined) {
                mutatorOptions.set(orderField, 'ASC');
            }
        }
    }

    /**
     * Retrieves many entities based on the parsed query string parameters and the provided
     * find options. This method applies filtering, sorting, and pagination logic before
     * executing the query and returning the results along with the total count.
     * 
     * @param findOptions - The TypeORM FindManyOptions used to configure the query.
     * @returns A Promise resolving to a GridView object containing the queried data and
     * total record count.
     */
    async getMany(findOptions: FindManyOptions<T>): Promise<GridView<T>> {
        const { take, skip, sort, filter } = this.#parsedQs;
        const mutatorOptions = new ObjectMutator(findOptions);

        if (filter) {
            this.#applyFilter(mutatorOptions, filter);
        }

        sort?.forEach(({ field, dir }) => {
            if (typeof dir === 'string') {
                mutatorOptions.set(`order.${field}`, dir);
            }
        });

        if (take || skip) {
            this.#appendKey(mutatorOptions);
        }

        let qb = this.#queryBuilder.setFindOptions(mutatorOptions.value);
        if (typeof take === 'number') {
            qb = qb.take(take);
        }

        if (typeof skip === 'number') {
            qb = qb.skip(skip);
        }

        const [ data, total ] = await qb.getManyAndCount();
        return { data, total };
    }
}