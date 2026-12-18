/**
 * Transforms the `value` of a filter before it is used.
 */
export type ValueParser = (v: any) => any;

/**
 * The values that take a `ValueParser`, instead of nested parsers.
 */
type Value = string | number | bigint | boolean | Date | Uint8Array;

/**
 * The parser of a property: a function for a value, nested parsers for a relation (or the
 * items of a `*-to-many` relation).
 */
type Node<V> = V extends Value
    ?   ValueParser
    :   V extends readonly (infer U)[]
    ?   Node<NonNullable<U>>
    :   V extends object
    ?   FilterColumnParser<V>
    :   ValueParser;

/**
 * Maps the properties of an entity to functions that transform the `value` of every filter
 * on that property before it is used. The properties of a relation are nested:
 * `{ details: { date: v => new Date(v) } }` applies to the filters on `details.date`.
 * Methods are left out, and every property is optional.
 *
 * @typeParam T - The entity. Without it, any nesting of parsers is accepted.
 */
export type FilterColumnParser<T = any> = {
    [K in keyof T as T[K] extends Function ? never : K & string]?: Node<NonNullable<T[K]>>;
};
