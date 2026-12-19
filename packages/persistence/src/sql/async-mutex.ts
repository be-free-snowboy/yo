/**
 * FIFO mutual exclusion for async work. SQLite connections are single-threaded and
 * a transaction is connection-wide state, so statements from unrelated callers must
 * never interleave with an open transaction.
 */
export class AsyncMutex {
    private tail: Promise<void> = Promise.resolve()

    /** Runs `task` after every previously queued task has settled. */
    lock<T>(task: () => Promise<T>): Promise<T> {
        const result = this.tail.then(task)
        this.tail = result.then(
            () => undefined,
            () => undefined
        )
        return result
    }
}
