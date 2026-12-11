import type { ObjectLiteral, SelectQueryBuilder, WhereExpressionBuilder } from 'typeorm';
import type { CompositeFilterDescriptor, FilterDescriptor } from '@progress/kendo-data-query';

import { Brackets } from 'typeorm';

import { QuerystringError } from '../querystring-error/index.js';
import { FieldResolver } from './filter-builder.field-resolver.js';
import { switchFn } from '../tool/switch-fn.js';

export class FilterBuilder {
    #composite: CompositeFilterDescriptor;
    #cteAlias?: string;
    #i = 0;

    constructor(composite: CompositeFilterDescriptor, cteAlias?: string) {
        this.#composite = composite;
        this.#cteAlias = cteAlias;
    }

    #recursiveTransform<T extends ObjectLiteral>(
        composite: CompositeFilterDescriptor,
        query: SelectQueryBuilder<T> | WhereExpressionBuilder,
        resolver: FieldResolver
    ): SelectQueryBuilder<T> | WhereExpressionBuilder {
        const whereFn = composite.logic === 'and' ? query.andWhere.bind(query) : query.orWhere.bind(query);

        composite.filters.forEach(filter => {
            if ((filter as CompositeFilterDescriptor).filters) {
                query = whereFn(new Brackets(qb => this.#recursiveTransform(filter as CompositeFilterDescriptor, qb, resolver)));
            } else {
                const { operator, field, value } = filter as FilterDescriptor;
                if (typeof field === 'string' && typeof operator === 'string') {
                    const resolvedField = resolver.resolve(field);
                    const [condition, parameters] = this.#buildCondition(operator, resolvedField, value, ++this.#i);
                    query = whereFn(condition, parameters);

                }
            }
        });

        return query;
    }

    #buildCondition(operator: string, field: string, value: any, keySuffix: number): [string, any?] {
        // The key must not depend on the field name: it is not safe to use in SQL
        const key = `filterKey${keySuffix}`;
        return switchFn<string, [string, any?]>(
            operator as string,
            new QuerystringError(`Invalid operator "${operator}"`),
            [ 'isnull',             [ `${field} IS     NULL` ] ],
            [ 'isnotnull',          [ `${field} IS NOT NULL` ] ],
            [ 'isempty',            [ `${field}     LIKE ''` ] ],
            [ 'isnotempty',         [ `${field} NOT LIKE ''` ] ],
            [ 'eq',                 [ `${field} =  :${key}`, { [key]: value } ] ],
            [ 'neq',                [ `${field} != :${key}`, { [key]: value } ] ],
            [ 'lt',                 [ `${field} <  :${key}`, { [key]: value } ] ],
            [ 'lte',                [ `${field} <= :${key}`, { [key]: value } ] ],
            [ 'gt',                 [ `${field} >  :${key}`, { [key]: value } ] ],
            [ 'gte',                [ `${field} >= :${key}`, { [key]: value } ] ],
            [ 'contains',           [ `${field} LIKE :${key}`,      { [key]: `%${value ?? ''}%` } ] ],
            [ 'doesnotcontain',     [ `${field} NOT LIKE :${key}`,  { [key]: `%${value ?? ''}%` } ] ],
            [ 'startswith',         [ `${field}     LIKE :${key}`,  { [key]: `${value ?? ''}%` } ] ],
            [ 'doesnotstartwith',   [ `${field} NOT LIKE :${key}`,  { [key]: `${value ?? ''}%` } ] ],
            [ 'endswith',           [ `${field}     LIKE :${key}`,  { [key]: `%${value ?? ''}` } ] ],
        );
    }

    /**
     * Appends the filter to the WHERE clause of the query.
     * @throws {QuerystringError} If a field or an operator of the filter is invalid.
     */
    append<T extends ObjectLiteral>(query: SelectQueryBuilder<T>): SelectQueryBuilder<T> {
        this.#i = 0; // Reset counter
        const resolver = new FieldResolver(query, this.#cteAlias);
        return this.#recursiveTransform(this.#composite, query, resolver) as SelectQueryBuilder<T>;
    }
}
