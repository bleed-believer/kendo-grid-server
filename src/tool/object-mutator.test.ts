import { deepStrictEqual, strictEqual, throws } from 'node:assert';
import { describe, it } from 'node:test';

import { ObjectMutator } from './object-mutator.js';

describe('ObjectMutator class', () => {
    it('get() → Case 01', () => {
        const mutator = new ObjectMutator<Record<string, unknown>>({
            text: 'ñeee',
            value: 111
        });

        strictEqual(mutator.get('text'), 'ñeee');
        strictEqual(mutator.get('value'), 111);
    });

    it('get() → Case 02', () => {
        const mutator = new ObjectMutator<Record<string, unknown>>({
            text: 'ñeee',
            value: 111,
            parameter: {
                set: true,
                id: 99999
            },
            coco: {
                grita: [
                    {
                        id: 55,
                        text: 'hijos'
                    },
                    {
                        id: 56,
                        text: 'de'
                    },
                    {
                        id: 57,
                        text: 'puta'
                    }
                ]
            }
        });

        strictEqual(mutator.get('text'), 'ñeee');
        strictEqual(mutator.get('value'), 111);
        strictEqual(mutator.get('coco.grita.0.id'), 55);
        strictEqual(mutator.get('coco.grita.0.text'), 'hijos');
        strictEqual(mutator.get('coco.grita.1.id'), 56);
        strictEqual(mutator.get('coco.grita.1.text'), 'de');
        strictEqual(mutator.get('coco.grita.2.id'), 57);
        strictEqual(mutator.get('coco.grita.2.text'), 'puta');
    });

    it('set() → Case 01', () => {
        const mutator = new ObjectMutator<Record<string, unknown>>({
            text: 'ñeee',
            value: 111
        });

        mutator.set('strength', 666);
        deepStrictEqual(mutator.value, {
            text: 'ñeee',
            value: 111,
            strength: 666
        });
    });

    it('set() → Case 02', () => {
        const mutator = new ObjectMutator<Record<string, unknown>>({
            text: 'ñeee',
            value: 111
        });

        mutator.set('parameter.set', true);
        mutator.set('parameter.id', 99999);
        mutator.set('coco.grita.0.id', 55);
        mutator.set('coco.grita.0.text', 'hijos');
        mutator.set('coco.grita.1.id', 56);
        mutator.set('coco.grita.1.text', 'de');
        mutator.set('coco.grita.2.id', 57);
        mutator.set('coco.grita.2.text', 'puta');
        deepStrictEqual(mutator.value, {
            text: 'ñeee',
            value: 111,
            parameter: {
                set: true,
                id: 99999
            },
            coco: {
                grita: [
                    {
                        id: 55,
                        text: 'hijos'
                    },
                    {
                        id: 56,
                        text: 'de'
                    },
                    {
                        id: 57,
                        text: 'puta'
                    }
                ]
            }
        });
    });

    describe('prototype pollution', () => {
        const paths = [
            'where.__proto__.pwned',
            '__proto__.pwned',
            'order.constructor.prototype.pwned',
            'where.prototype.pwned',
        ];

        for (const path of paths) {
            it(`set("${path}") throws`, () => {
                const mutator = new ObjectMutator<Record<string, unknown>>({});
                throws(() => mutator.set(path, 'yes'));
                strictEqual(({} as Record<string, unknown>).pwned, undefined);
                strictEqual(Object.prototype.hasOwnProperty.call(Object.prototype, 'pwned'), false);
            });

            it(`get("${path}") throws`, () => {
                const mutator = new ObjectMutator<Record<string, unknown>>({ where: {}, order: {} });
                throws(() => mutator.get(path));
            });
        }

        it('get() does not return inherited properties', () => {
            const mutator = new ObjectMutator<Record<string, unknown>>({ where: {} });
            strictEqual(mutator.get('where.toString'), undefined);
            strictEqual(mutator.get('where.hasOwnProperty'), undefined);
            strictEqual(mutator.get('missing.value'), undefined);
        });

        it('get() keeps null values', () => {
            const mutator = new ObjectMutator<Record<string, unknown>>({ where: { name: null } });
            strictEqual(mutator.get('where.name'), null);
        });

        it('set() shadows inherited properties instead of walking them', () => {
            const mutator = new ObjectMutator<Record<string, unknown>>({ where: {} });
            mutator.set('where.toString.pwned', 'yes');

            strictEqual((Object.prototype.toString as unknown as Record<string, unknown>).pwned, undefined);
            deepStrictEqual(mutator.value, { where: { toString: { pwned: 'yes' } } });
        });
    });
});
