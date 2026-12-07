export interface Sequence<T> {
    /**
     * The next value of the sequence, a value to use in a query, like the value of a column in an insert: each one
     * gives a new value
     */
    nextValue(): T
    /** The current value of the sequence, the last one given in this session, a value to use in a query */
    currentValue(): T
}
