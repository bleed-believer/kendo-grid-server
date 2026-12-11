/**
 * Thrown when the querystring sent by the client is invalid: a malformed `$filter`,
 * `$orderby`, `$top` or `$skip`, or a field name that is not a plain identifier.
 * Catch it to answer with a `400 Bad Request`.
 */
export class QuerystringError extends Error {
    constructor(message: string, options?: ErrorOptions) {
        super(message, options);
        this.name = 'QuerystringError';
    }
}
