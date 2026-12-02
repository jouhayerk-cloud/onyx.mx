import {
    extractCrateVendors,
    getDynamicCrateIdComponents,
    isCrate826,
    parseCrateIndex,
    parseCrateSummaryMeta,
    serializeCrateSummaryMeta
} from './crateNaming';

export interface PersistCrateMetadataParams {
    crate: any;
    bruteWeight?: number | null;
    crateIndex?: number | null;
    description?: string;
    allCrates?: any[];
    allInventory?: any[];
    db?: any;
    supabase: any;
}

export interface PersistCrateMetadataResult {
    contents_summary: string;
    description?: string;
    bruteWeight?: number;
    crateIndex?: number;
}

/**
 * Persists brute weight ([BW:N]), custom crate index ([IDX:N]), and/or notes
 * (logistics.description) to both Supabase and RxDB without mutating `updated_at`
 * on already-packed crates so container date/era stays immutable.
 */
export async function persistCrateMetadata({
    crate,
    bruteWeight,
    crateIndex,
    description,
    allCrates,
    allInventory,
    db,
    supabase
}: PersistCrateMetadataParams): Promise<PersistCrateMetadataResult> {
    const existingMeta = parseCrateSummaryMeta(crate?.contents_summary, crate?.brute_weight_kg);
    const nextBruteWeight = bruteWeight !== undefined ? bruteWeight : existingMeta.bruteWeight;
    const nextCrateIndex = crateIndex !== undefined ? crateIndex : existingMeta.crateIndex;

    const newSummary = serializeCrateSummaryMeta({
        cleanSummary: existingMeta.cleanSummary,
        bruteWeight: nextBruteWeight,
        crateIndex: nextCrateIndex
    });

    const payload: Record<string, any> = { contents_summary: newSummary };
    if (description !== undefined) {
        payload.description = description;
    }

    // Handle index collision within the same era + vendor group when explicitly setting crateIndex >= 1.
    if (
        crateIndex !== undefined &&
        crateIndex !== null &&
        Number.isInteger(crateIndex) &&
        crateIndex >= 1 &&
        allCrates &&
        allInventory &&
        crate?.inventory_ids &&
        crate?.status !== 'Empty'
    ) {
        const is826 = isCrate826(crate);
        const vendorsStr = extractCrateVendors(crate, allInventory).join('');
        const prevSeq = getDynamicCrateIdComponents(crate, allCrates, allInventory).seqNumber;

        const colliding = allCrates.filter(other => {
            if (!other || other.id === crate.id) return false;
            if (!other.inventory_ids || other.status === 'Empty') return false;
            if (isCrate826(other) !== is826) return false;
            if (extractCrateVendors(other, allInventory).join('') !== vendorsStr) return false;
            return parseCrateIndex(other) === crateIndex;
        });

        for (let i = 0; i < colliding.length; i++) {
            const other = colliding[i];
            const otherMeta = parseCrateSummaryMeta(other.contents_summary, other.brute_weight_kg);
            const swapTarget = i === 0 && prevSeq > 0 && prevSeq !== crateIndex ? prevSeq : null;
            const otherSummary = serializeCrateSummaryMeta({
                cleanSummary: otherMeta.cleanSummary,
                bruteWeight: otherMeta.bruteWeight,
                crateIndex: swapTarget
            });
            const { error: swapErr } = await supabase
                .from('logistics')
                .update({ contents_summary: otherSummary })
                .eq('id', other.id);
            if (swapErr) throw swapErr;
            if (db) {
                const otherDoc = await db.logistics.findOne({ selector: { id: other.id } }).exec();
                if (otherDoc) await otherDoc.patch({ contents_summary: otherSummary });
            }
        }
    }

    const { error } = await supabase
        .from('logistics')
        .update(payload)
        .eq('id', crate.id);
    if (error) throw error;

    if (db) {
        const lDoc = await db.logistics.findOne({ selector: { id: crate.id } }).exec();
        if (lDoc) await lDoc.patch(payload);
    }

    return {
        contents_summary: newSummary,
        description,
        bruteWeight: nextBruteWeight && nextBruteWeight > 0 ? nextBruteWeight : undefined,
        crateIndex: nextCrateIndex && nextCrateIndex >= 1 ? Math.floor(nextCrateIndex) : undefined
    };
}
