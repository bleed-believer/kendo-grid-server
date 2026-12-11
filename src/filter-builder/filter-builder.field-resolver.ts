import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import type { JoinAttribute } from 'typeorm/query-builder/JoinAttribute.js';

import { QuerystringError } from '../querystring-error/index.js';
import { FieldPath } from '../field-path/index.js';

/**
 * Turns a field name received from the client into the SQL expression used in the
 * WHERE clause of a query, after validating it with `FieldPath`.
 *
 * - With a CTE alias: the field must have 1 segment, and its name is escaped with the
 *   driver (`CTE."name"`).
 * - Without it: `field` resolves to `mainAlias.field`, and `relation.field` to
 *   `joinAlias.field` using the joins of the query. TypeORM then maps and escapes those
 *   property names to their columns.
 */
export class FieldResolver {
    #mainAlias: string;
    #cteAlias?: string;
    #escape: (name: string) => string;
    #joins: JoinAttribute[];

    constructor(
        query: Pick<SelectQueryBuilder<ObjectLiteral>, 'connection' | 'expressionMap'>,
        cteAlias?: string
    ) {
        const driver = query.connection.driver;
        this.#escape = name => driver.escape(name);
        this.#mainAlias = query.expressionMap.mainAlias?.name ?? '';
        this.#joins = query.expressionMap.joinAttributes;
        this.#cteAlias = cteAlias;
    }

    #resolveRelation(relation: string, field: string): string {
        const join = this.#joins.find(j => j.relation?.propertyPath === relation);
        if (!join) {
            throw new QuerystringError(`The relation "${relation}" is not joined in the query.`);
        }

        return `${join.alias.name}.${field}`;
    }

    /**
     * @throws {QuerystringError} If the field is invalid, or its relation is not joined.
     */
    resolve(field: unknown): string {
        if (this.#cteAlias) {
            const [ name ] = new FieldPath(field, 1).segments;
            return `${this.#cteAlias}.${this.#escape(name)}`;
        }

        const [ first, second ] = new FieldPath(field, 2).segments;
        return second == null
            ?   `${this.#mainAlias}.${first}`
            :   this.#resolveRelation(first, second);
    }
}
