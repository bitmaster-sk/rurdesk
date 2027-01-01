export interface LivePageRes<T> {
    items: T[];
    /** Null on the last page. */
    nextCursor: string | null;
}
