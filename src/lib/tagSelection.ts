// Selects records from a pasted list of tags (any separators).
export function selectByTags<T extends string | number>(
    records: { row: T; source?: string; book_barcode?: string | null; is_hidden?: boolean | null }[],
    text: string,
): { ids: T[]; missing: string[] } {
    const byTag = new Map<string, T>();
    for (const r of records) {
        const tag = String(r.book_barcode ?? '').trim().toUpperCase();
        if (tag && !r.is_hidden && r.source !== 'production') byTag.set(tag, r.row);
    }
    // A pasted item link counts as its tag.
    const bare = text.replace(/https?:\/\/\S*?[?&]tagid=/gi, ' ');
    const wanted = [...new Set(bare.toUpperCase().match(/[A-Z0-9-]+/g) ?? [])];
    return {
        ids: wanted.flatMap(t => (byTag.has(t) ? [byTag.get(t)!] : [])),
        missing: wanted.filter(t => !byTag.has(t)),
    };
}
