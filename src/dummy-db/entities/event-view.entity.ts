import { ViewColumn, ViewEntity } from 'typeorm';

/**
 * A view over `Event` without primary columns, like most views mapped with TypeORM.
 */
@ViewEntity({
    name: 'EventView',
    expression: /* sql */ `SELECT "title", "description", "id" AS "code" FROM "Event"`
})
export class EventView {
    @ViewColumn()
    title!: string;

    @ViewColumn()
    description!: string;

    @ViewColumn()
    code!: number;
}
