// deepPick and deepOmit never write in the object they receive: with a path and another one under it (`['a', 'a.b']`,
// in either order) the first picks the object whole, and the result is the same as with that path alone. The object given here is frozen, with a getter without setter, so a write would throw.

import { describe, expect, test } from '../../lib/testRunner.js'
import { deepOmit, deepPick } from '#ts-sql-query'

class WithGetter {
    get b(): number {
        return 2
    }
    c = 3
}

interface Model {
    a: WithGetter
    d: { e: number; f: number }
}

function frozenModel(): Model {
    const a = Object.freeze(new WithGetter())
    const d = Object.freeze({ e: 5, f: 6 })
    return Object.freeze({ a, d })
}

describe('deepPick and deepOmit leave the object they receive as it is', () => {
    test('deepPick with a path and another one under it picks the object whole', () => {
        const model = frozenModel()
        const picked = deepPick(model, ['a', 'a.b'])
        expect(picked).toEqual({ a: model.a })
        expect(picked.a).toBe(model.a)
    })

    test('deepPick with a path under another one before it picks the object whole', () => {
        const model = frozenModel()
        const picked = deepPick(model, ['d.e', 'd'])
        expect(picked).toEqual({ d: { e: 5, f: 6 } })
        expect(picked.d).toBe(model.d)
    })

    test('deepPick of a path under an object copies the object and leaves the original as it is', () => {
        const model = frozenModel()
        const picked = deepPick(model, ['d.e', 'a.c'])
        expect(picked).toEqual({ d: { e: 5 }, a: { c: 3 } })
        expect(model.d).toEqual({ e: 5, f: 6 })
    })

    test('deepOmit with a path and another one under it leaves the object as it is', () => {
        const model = frozenModel()
        expect(deepOmit(model, ['d', 'd.e'])).toEqual({ a: model.a })
        expect(deepOmit(model, ['d.e'])).toEqual({ a: model.a, d: { f: 6 } })
        expect(model.d).toEqual({ e: 5, f: 6 })
    })
})
