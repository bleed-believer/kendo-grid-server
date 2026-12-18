import type { CompositeFilterDescriptor, FilterDescriptor, SortDescriptor } from '@progress/kendo-data-query';
import type { FilterColumnParser, ValueParser } from '../interfaces/index.js';
import type { ParsedQs } from './interfaces/index.js';

import { QuerystringError } from '../querystring-error/index.js';
import { FieldPath } from '../field-path/index.js';

export class QuerystringParser {
    #qs: string;
    #filterColumnParsers: FilterColumnParser;

    get querystring(): string {
        return this.#qs;
    }

    constructor(
        url: string,
        filterColumnParsers?: FilterColumnParser
    ) {
        this.#qs = url.includes('?')
            ?   url.replace(/^[^?]+\?+/gi, '')
            :   '';

        this.#filterColumnParsers = filterColumnParsers ?? {};
    }

    /**
     * Gets the parser of a field, walking its segments through the nested parsers. Only
     * own properties are walked, so a field like `toString` never gets an inherited
     * function.
     */
    #getFilterColumnParser(field: string): ValueParser | undefined {
        let node: FilterColumnParser | ValueParser | undefined = this.#filterColumnParsers;
        for (const segment of field.split('.')) {
            if (typeof node !== 'object' || node == null || !Object.hasOwn(node, segment)) {
                return undefined;
            }

            node = node[segment];
        }

        return typeof node === 'function' ? node : undefined;
    }

    #decode(name: string, raw: string): string {
        try {
            return decodeURIComponent(raw);
        } catch (err) {
            throw new QuerystringError(`\`${name}\` is not properly URI encoded.`, { cause: err });
        }
    }

    #parseInteger(name: string, raw: string | undefined): number | undefined {
        const value = parseInt(raw as string);
        if (isNaN(value)) {
            return undefined;
        }

        if (value < 0) {
            throw new QuerystringError(`\`${name}\` cannot be negative.`);
        }

        return value;
    }

    #validateSort(o: SortDescriptor): void {
        if (o == null) {
            throw new QuerystringError('`SortDescriptor` cannot be null or undefined.');
        }

        // Throws if the field is not a valid identifier path
        new FieldPath(o.field);

        switch (o.dir) {
            case 'asc':
            case 'desc': {
                break;
            }

            default: {
                if (o.dir == null) {
                    delete o.dir;
                } else {
                    throw new QuerystringError('`SortDescriptor.dir` must be "asc" or "desc".');
                }
            }
        }
    }

    #parseSort(raw: string): SortDescriptor[] {
        const sorts: SortDescriptor[] = this.#decode('$orderby', raw)
            .split(/\s*,\s*/gi)
            .map(r => {
                    const [ field, dir ] = r.split(/\s+/gi);
                    return { field, dir } as SortDescriptor;
            });

        for (const sort of sorts) {
            this.#validateSort(sort);
        }

        return sorts;
    }

    #validateFilter(o: CompositeFilterDescriptor | FilterDescriptor): void {
        if (typeof o !== 'object' || o == null) {
            throw new QuerystringError('Every filter in `$filter` must be an object.');
        }

        if (
            (o as CompositeFilterDescriptor).filters instanceof Array
        ) {
            if (
                (o as CompositeFilterDescriptor).logic !== 'and' &&
                (o as CompositeFilterDescriptor).logic !== 'or'
            ) {
                throw new QuerystringError('`CompositeFilterDescriptor.logic` must be "and" or "or".');
            } else {
                for (const filter of (o as CompositeFilterDescriptor).filters) {
                    this.#validateFilter(filter);
                }
            }
        } else if (
            typeof (o as FilterDescriptor).field !== 'string' ||
            typeof (o as FilterDescriptor).operator !== 'string'
        ) {
            throw new QuerystringError(
                    'The input object must implements `Composite FilterDescriptor` '
                +   'or `FilterDescriptor` interface.'
            );
        } else {
            // Throws if the field is not a valid identifier path
            new FieldPath((o as FilterDescriptor).field);
        }
    }

    #parseFilterColumnValues(o: CompositeFilterDescriptor | FilterDescriptor): void {
        if ((o as CompositeFilterDescriptor).filters instanceof Array) {
            // Iterar recursivamente dentro de los filtros anidados
            for (const filter of (o as CompositeFilterDescriptor).filters) {
                this.#parseFilterColumnValues(filter);
            }
        } else if (
            typeof (o as FilterDescriptor).field === 'string' &&
            typeof (o as FilterDescriptor).operator === 'string'
        ) {
            // Buscar el parseador para el filtro
            const parser = this.#getFilterColumnParser((o as FilterDescriptor).field as string);
            if (parser) {
                (o as FilterDescriptor).value = parser((o as FilterDescriptor).value);
            }
        }
    }

    #parseFilter(raw: string): CompositeFilterDescriptor {
        const text = this.#decode('$filter', raw);
        let filters: CompositeFilterDescriptor;
        try {
            filters = JSON.parse(text);
        } catch (err) {
            throw new QuerystringError('`$filter` is not a valid JSON.', { cause: err });
        }

        if (!((filters as CompositeFilterDescriptor | null)?.filters instanceof Array)) {
            throw new QuerystringError('`$filter` must be a `CompositeFilterDescriptor`.');
        }

        this.#validateFilter(filters);
        this.#parseFilterColumnValues(filters);

        return filters;
    }

    /**
     * Parses the querystring into the paging, sorting and filtering options.
     * @throws {QuerystringError} If any of the parameters is invalid.
     */
    parse(): ParsedQs {
        const out: ParsedQs = {};
        const raw: Record<string, string> = Object.fromEntries(
            this.#qs
                .split('&')
                .map(i => {
                    const o = i.split('=') as [ string, any? ];
                    if (o.length === 1) {
                        o.push(undefined);
                    }

                    return o;
                })
        );

        const take = this.#parseInteger('$top', raw.$top);
        if (take != null) {
            out.take = take;
        }

        const skip = this.#parseInteger('$skip', raw.$skip);
        if (skip != null) {
            out.skip = skip;
        }

        if (raw.$orderby) {
            out.sort = this.#parseSort(raw.$orderby);
        }

        if (raw.$filter) {
            out.filter = this.#parseFilter(raw.$filter);
        }

        return out;
    }
}
