// The fixture of RecursiveTypes.test.ts: the fluent API, which RecursiveTypes must not report. Two interfaces whose
// methods return each other, and an alias that chooses one by the state, walking nothing
export type NextOf<STATE> = STATE extends 'ordered' ? Select<STATE> : Where<STATE>

export interface Select<STATE> {
    where(): NextOf<STATE>
}

export interface Where<STATE> {
    orderBy(): Select<STATE>
}
