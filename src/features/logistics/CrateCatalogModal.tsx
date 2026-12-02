import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    BookOpen,
    CheckCircle2,
    Download,
    FileText,
    Layers,
    Loader2,
    Printer,
    RefreshCw,
    Save,
    Scale,
    ShieldCheck,
    StickyNote,
    X
} from 'lucide-react';
import toast from '../onyxIsland/notify/toast';
import { supabase } from '../../lib/supabase';
import { tr } from '../../lib/i18n';
import {
    getDynamicCrateIdComponents,
    parseCrateBruteWeight
} from '../../lib/crateNaming';
import { persistCrateMetadata } from '../../lib/cratePersistence';
import {
    exportCrateCatalogPdf,
    type CrateCatalogOverride
} from '../../lib/crateCatalogPdf';

export interface CrateCatalogModalProps {
    isOpen: boolean;
    crates: any[];
    allCrates: any[];
    allInventory: any[];
    initialShipmentTitle?: string;
    initialShipmentNotes?: string;
    onClose: () => void;
    onSaved?: () => void;
}

interface EditableDraft {
    bruteWeight: string;
    notes: string;
    initialBrute: string;
    initialNotes: string;
}

export const CrateCatalogModal: React.FC<CrateCatalogModalProps> = ({
    isOpen,
    crates,
    allCrates,
    allInventory,
    initialShipmentTitle,
    initialShipmentNotes,
    onClose,
    onSaved
}) => {
    const isMulti = crates.length > 1;
    const defaultTitle = useMemo(() => {
        if (initialShipmentTitle?.trim()) return initialShipmentTitle.trim();
        if (crates.length === 1) {
            const id = getDynamicCrateIdComponents(crates[0], allCrates, allInventory).formatted;
            return `Crate Catalog · ${id}`;
        }
        return `Crate Catalog · ${crates.length} Units`;
    }, [initialShipmentTitle, crates, allCrates, allInventory]);

    const [docTitle, setDocTitle] = useState(defaultTitle);
    const [shipmentNotes, setShipmentNotes] = useState(initialShipmentNotes || '');
    const [branding, setBranding] = useState<'MultiBrand' | 'ArtOfDecor' | 'RareEarth'>('MultiBrand');
    const [includeAxoSummary, setIncludeAxoSummary] = useState(true);
    const [includeManifest, setIncludeManifest] = useState(true);

    const [drafts, setDrafts] = useState<Record<string, EditableDraft>>({});
    const [isSavingMeta, setIsSavingMeta] = useState(false);
    const [isGenerating, setIsGenerating] = useState(false);
    const [progress, setProgress] = useState(0);
    const [statusText, setStatusText] = useState('');
    const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
    const [pdfFilename, setPdfFilename] = useState('Crate_Catalog.pdf');

    const activeBlobRef = useRef<string | null>(null);
    const iframeRef = useRef<HTMLIFrameElement | null>(null);

    const revokeActiveBlob = useCallback(() => {
        if (activeBlobRef.current) {
            URL.revokeObjectURL(activeBlobRef.current);
            activeBlobRef.current = null;
        }
    }, []);

    useEffect(() => {
        if (!isOpen) {
            revokeActiveBlob();
            setPdfBlobUrl(null);
            return;
        }
        setDocTitle(defaultTitle);
        setShipmentNotes(initialShipmentNotes || '');
        const initDrafts: Record<string, EditableDraft> = {};
        for (const c of crates) {
            const bw = parseCrateBruteWeight(c);
            const bwStr = bw !== undefined ? String(bw) : '';
            const notesStr = String(c.description || '');
            initDrafts[String(c.id)] = {
                bruteWeight: bwStr,
                notes: notesStr,
                initialBrute: bwStr,
                initialNotes: notesStr
            };
        }
        setDrafts(initDrafts);
    }, [isOpen, crates, defaultTitle, initialShipmentNotes, revokeActiveBlob]);

    useEffect(() => {
        return () => revokeActiveBlob();
    }, [revokeActiveBlob]);

    const hasDirtyMeta = useMemo(() => {
        return Object.values(drafts).some(
            d => d.bruteWeight.trim() !== d.initialBrute.trim() || d.notes.trim() !== d.initialNotes.trim()
        );
    }, [drafts]);

    const buildOverrides = useCallback((): Record<string, CrateCatalogOverride> => {
        const out: Record<string, CrateCatalogOverride> = {};
        for (const [id, d] of Object.entries(drafts)) {
            const num = parseFloat(d.bruteWeight.trim());
            out[id] = {
                bruteWeight: Number.isFinite(num) && num > 0 ? num : null,
                notes: d.notes.trim()
            };
        }
        return out;
    }, [drafts]);

    const handleSaveMetadata = useCallback(async (silent = false) => {
        const dirtyEntries = crates.filter(c => {
            const d = drafts[String(c.id)];
            if (!d) return false;
            return d.bruteWeight.trim() !== d.initialBrute.trim() || d.notes.trim() !== d.initialNotes.trim();
        });
        if (dirtyEntries.length === 0) return true;

        setIsSavingMeta(true);
        const tid = silent ? undefined : toast.loading(tr("Saving Weight & Notes..."));
        try {
            const db = (window as any).onyxDb;
            for (const c of dirtyEntries) {
                const d = drafts[String(c.id)];
                const rawBw = d.bruteWeight.trim();
                const parsedBw = rawBw === '' ? null : parseFloat(rawBw);
                if (parsedBw !== null && (!Number.isFinite(parsedBw) || parsedBw < 0)) {
                    throw new Error(tr("Invalid brute weight value"));
                }
                await persistCrateMetadata({
                    crate: c,
                    bruteWeight: parsedBw,
                    description: d.notes.trim(),
                    db,
                    supabase
                });
            }
            setDrafts(prev => {
                const next = { ...prev };
                for (const c of dirtyEntries) {
                    const id = String(c.id);
                    if (next[id]) {
                        next[id] = {
                            ...next[id],
                            initialBrute: next[id].bruteWeight.trim(),
                            initialNotes: next[id].notes.trim()
                        };
                    }
                }
                return next;
            });
            onSaved?.();
            if (!silent) toast.success(tr("Weight and notes saved"), { id: tid });
            return true;
        } catch (err: any) {
            toast.error(err?.message || tr("Failed to save metadata"), { id: tid });
            return false;
        } finally {
            setIsSavingMeta(false);
        }
    }, [crates, drafts, onSaved]);

    const generatePreview = useCallback(async (saveFirst = false) => {
        if (crates.length === 0) return;
        if (saveFirst && hasDirtyMeta) {
            await handleSaveMetadata(true);
        }
        setIsGenerating(true);
        setProgress(5);
        setStatusText(tr("Building Crate Catalog..."));
        try {
            const result = await exportCrateCatalogPdf(crates, allCrates, allInventory, {
                title: docTitle,
                shipmentNotes,
                branding,
                includeAxoSummary: includeAxoSummary || !includeManifest,
                includeManifest,
                mode: 'blob',
                overrides: buildOverrides(),
                onProgress: (pct, msg) => {
                    setProgress(pct);
                    if (msg) setStatusText(msg);
                }
            });
            revokeActiveBlob();
            activeBlobRef.current = result.blobUrl;
            setPdfBlobUrl(result.blobUrl);
            setPdfFilename(result.filename);
        } catch (err: any) {
            toast.error(err?.message || tr("Failed to generate Crate Catalog"));
        } finally {
            setIsGenerating(false);
        }
    }, [
        crates,
        allCrates,
        allInventory,
        docTitle,
        shipmentNotes,
        branding,
        includeAxoSummary,
        includeManifest,
        hasDirtyMeta,
        handleSaveMetadata,
        buildOverrides,
        revokeActiveBlob
    ]);

    // Auto-build preview when modal opens with crates
    useEffect(() => {
        if (!isOpen || crates.length === 0) return;
        const timer = setTimeout(() => {
            void generatePreview(false);
        }, 120);
        return () => clearTimeout(timer);
        // Intentionally run on open / selected crate list change only
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, crates]);

    const handleDownload = () => {
        if (!pdfBlobUrl) return;
        const a = document.createElement('a');
        a.href = pdfBlobUrl;
        a.download = pdfFilename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    };

    const handlePrint = () => {
        if (!pdfBlobUrl) return;
        try {
            const win = iframeRef.current?.contentWindow;
            if (win) {
                win.focus();
                win.print();
                return;
            }
        } catch {
            // Fallback to opening PDF tab when embedded viewer blocks programmatic print
        }
        window.open(pdfBlobUrl, '_blank', 'noopener,noreferrer');
    };

    if (!isOpen) return null;

    return createPortal(
        <div
            className="ui-root fixed inset-0 z-[20050] flex items-center justify-center p-3 sm:p-5 bg-black/70 backdrop-blur-2xl animate-in fade-in duration-200"
            onClick={onClose}
        >
            <div
                className="w-[min(97vw,1260px)] h-[92vh] rounded-[28px] bg-[rgba(12,18,22,0.82)] backdrop-blur-3xl border border-white/[0.14] shadow-[0_30px_90px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.18)] text-white flex flex-col overflow-hidden"
                onClick={e => e.stopPropagation()}
            >
                {/* Modal Top Header */}
                <div className="px-5 sm:px-6 py-4 border-b border-white/[0.1] flex flex-wrap items-center justify-between gap-3 shrink-0 bg-white/[0.02]">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-300">
                            <BookOpen size={20} />
                        </div>
                        <div>
                            <div className="flex items-center gap-2">
                                <h2 className="text-base font-extrabold tracking-tight text-white">
                                    {tr("Crate Catalog")}
                                </h2>
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 border border-emerald-400/30 text-emerald-300">
                                    <ShieldCheck size={11} />
                                    {tr("No Financial Data")}
                                </span>
                            </div>
                            <p className="text-[11px] text-white/50">
                                {tr("Hairline axo summary + PNG cutouts manifest · Printable crate inventory")}
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        {pdfBlobUrl && (
                            <>
                                <button
                                    type="button"
                                    onClick={handlePrint}
                                    className="h-9 px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.14] text-xs font-bold text-white flex items-center gap-1.5 transition cursor-pointer"
                                >
                                    <Printer size={14} />
                                    <span>{tr("Print Catalog")}</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={handleDownload}
                                    className="h-9 px-4 rounded-full bg-cyan-400 hover:bg-cyan-300 text-[#041820] text-xs font-extrabold flex items-center gap-1.5 transition cursor-pointer"
                                >
                                    <Download size={14} />
                                    <span>{tr("Download PDF")}</span>
                                </button>
                            </>
                        )}
                        <button
                            type="button"
                            onClick={onClose}
                            className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.1] flex items-center justify-center text-white/60 hover:text-white transition cursor-pointer"
                            aria-label={tr("Close")}
                        >
                            <X size={16} />
                        </button>
                    </div>
                </div>

                {/* Main Split Workspace */}
                <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
                    {/* Left Control & Savable Metadata Pane */}
                    <div className="w-full lg:w-[390px] shrink-0 border-b lg:border-b-0 lg:border-r border-white/[0.1] flex flex-col overflow-hidden bg-white/[0.015]">
                        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 custom-scrollbar">
                            {/* Document Title */}
                            <div className="space-y-1">
                                <label className="text-[10px] font-bold uppercase tracking-wider text-white/45">
                                    {tr("Catalog Title")}
                                </label>
                                <input
                                    type="text"
                                    value={docTitle}
                                    onChange={e => setDocTitle(e.target.value)}
                                    className="w-full h-9 px-3 rounded-xl bg-white/[0.05] border border-white/[0.12] text-xs font-semibold text-white outline-none focus:border-cyan-400/60"
                                />
                            </div>

                            {/* Sections & Branding */}
                            <div className="grid grid-cols-2 gap-2">
                                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-white/[0.04] border border-white/[0.09] cursor-pointer text-[11px] font-semibold">
                                    <input
                                        type="checkbox"
                                        checked={includeAxoSummary}
                                        onChange={e => {
                                            const next = e.target.checked;
                                            if (!next && !includeManifest) return;
                                            setIncludeAxoSummary(next);
                                        }}
                                        className="accent-cyan-400"
                                    />
                                    <Layers size={13} className="text-cyan-300 shrink-0" />
                                    <span className="truncate">{tr("Axo Summary")}</span>
                                </label>
                                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-white/[0.04] border border-white/[0.09] cursor-pointer text-[11px] font-semibold">
                                    <input
                                        type="checkbox"
                                        checked={includeManifest}
                                        onChange={e => {
                                            const next = e.target.checked;
                                            if (!next && !includeAxoSummary) return;
                                            setIncludeManifest(next);
                                        }}
                                        className="accent-cyan-400"
                                    />
                                    <FileText size={13} className="text-cyan-300 shrink-0" />
                                    <span className="truncate">{tr("Cutouts Manifest")}</span>
                                </label>
                            </div>

                            {/* Branding */}
                            <div className="flex items-center gap-1.5">
                                {([
                                    ['MultiBrand', 'Onyx.mx'],
                                    ['ArtOfDecor', 'Art of Decor'],
                                    ['RareEarth', 'Rare Earth']
                                ] as const).map(([key, label]) => (
                                    <button
                                        key={key}
                                        type="button"
                                        onClick={() => setBranding(key)}
                                        className={`flex-1 h-8 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                                            branding === key
                                                ? 'bg-cyan-400/20 border-cyan-400/50 text-white'
                                                : 'bg-white/[0.03] border-white/[0.08] text-white/50 hover:text-white'
                                        }`}
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>

                            {isMulti && (
                                <div className="space-y-1">
                                    <label className="text-[10px] font-bold uppercase tracking-wider text-white/45">
                                        {tr("Shipment Notes")}
                                    </label>
                                    <textarea
                                        value={shipmentNotes}
                                        onChange={e => setShipmentNotes(e.target.value)}
                                        rows={2}
                                        placeholder={tr("Optional shipment overview notes...")}
                                        className="w-full p-2.5 rounded-xl bg-white/[0.04] border border-white/[0.1] text-xs text-white outline-none focus:border-cyan-400/60 resize-none"
                                    />
                                </div>
                            )}

                            {/* Editable Brute Weight & Notes Per Crate */}
                            <div className="space-y-2.5 pt-1">
                                <div className="flex items-center justify-between">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-white/45">
                                        {tr("Crate Weight & Notes")} ({crates.length})
                                    </span>
                                    {hasDirtyMeta && (
                                        <span className="text-[10px] font-semibold text-amber-300">
                                            {tr("Unsaved edits")}
                                        </span>
                                    )}
                                </div>

                                {crates.map(crate => {
                                    const id = String(crate.id);
                                    const draft = drafts[id] || {
                                        bruteWeight: '',
                                        notes: '',
                                        initialBrute: '',
                                        initialNotes: ''
                                    };
                                    const parts = getDynamicCrateIdComponents(crate, allCrates, allInventory);
                                    const isDirty =
                                        draft.bruteWeight.trim() !== draft.initialBrute.trim() ||
                                        draft.notes.trim() !== draft.initialNotes.trim();

                                    return (
                                        <div
                                            key={id}
                                            className={`p-3 rounded-2xl border space-y-2.5 transition ${
                                                isDirty
                                                    ? 'bg-cyan-500/[0.07] border-cyan-400/35'
                                                    : 'bg-white/[0.03] border-white/[0.09]'
                                            }`}
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-xs font-extrabold font-mono text-white">
                                                    {parts.formatted}
                                                </span>
                                                <span className="text-[10px] font-mono text-white/50">
                                                    {crate.width_cm}×{crate.length_cm}×{crate.height_cm} cm
                                                </span>
                                            </div>

                                            <label className="flex items-center justify-between gap-2 text-[11px] text-white/70">
                                                <span className="inline-flex items-center gap-1.5 font-semibold">
                                                    <Scale size={12} className="text-cyan-300" />
                                                    {tr("Brute Weight (KG)")}
                                                </span>
                                                <input
                                                    type="number"
                                                    step="0.1"
                                                    placeholder="0.0"
                                                    value={draft.bruteWeight}
                                                    onChange={e =>
                                                        setDrafts(prev => ({
                                                            ...prev,
                                                            [id]: { ...draft, bruteWeight: e.target.value }
                                                        }))
                                                    }
                                                    className="w-24 h-8 px-2.5 rounded-lg bg-black/30 border border-white/[0.14] text-right font-mono text-xs font-bold text-white outline-none focus:border-cyan-400/60"
                                                />
                                            </label>

                                            <div className="space-y-1">
                                                <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-white/55">
                                                    <StickyNote size={11} className="text-cyan-300" />
                                                    {tr("Editable Crate Notes")}
                                                </span>
                                                <textarea
                                                    rows={2}
                                                    value={draft.notes}
                                                    onChange={e =>
                                                        setDrafts(prev => ({
                                                            ...prev,
                                                            [id]: { ...draft, notes: e.target.value }
                                                        }))
                                                    }
                                                    placeholder={tr("Add crate handling or content notes...")}
                                                    className="w-full p-2 rounded-lg bg-black/30 border border-white/[0.12] text-xs text-white outline-none focus:border-cyan-400/60 resize-none"
                                                />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Sidebar Sticky Action Footer */}
                        <div className="p-4 border-t border-white/[0.1] bg-black/25 space-y-2 shrink-0">
                            <button
                                type="button"
                                disabled={!hasDirtyMeta || isSavingMeta}
                                onClick={() => void handleSaveMetadata(false)}
                                className="w-full h-9 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] disabled:opacity-40 border border-white/[0.12] text-xs font-bold text-white flex items-center justify-center gap-2 transition cursor-pointer"
                            >
                                {isSavingMeta ? (
                                    <Loader2 size={14} className="animate-spin" />
                                ) : hasDirtyMeta ? (
                                    <Save size={14} />
                                ) : (
                                    <CheckCircle2 size={14} className="text-emerald-400" />
                                )}
                                <span>
                                    {hasDirtyMeta ? tr("Save Weight & Notes") : tr("Weight & Notes Saved")}
                                </span>
                            </button>

                            <button
                                type="button"
                                disabled={isGenerating}
                                onClick={() => void generatePreview(true)}
                                className="w-full h-10 rounded-xl bg-gradient-to-r from-cyan-400 to-sky-400 hover:brightness-110 disabled:opacity-50 text-[#041820] text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition cursor-pointer"
                            >
                                {isGenerating ? (
                                    <Loader2 size={14} className="animate-spin" />
                                ) : (
                                    <RefreshCw size={14} />
                                )}
                                <span>
                                    {hasDirtyMeta ? tr("Save & Refresh Catalog") : tr("Refresh Preview")}
                                </span>
                            </button>
                        </div>
                    </div>

                    {/* Right Live PDF Preview Pane */}
                    <div className="flex-1 min-h-0 flex flex-col bg-black/35 relative p-3 sm:p-4">
                        {isGenerating ? (
                            <div className="flex-1 flex flex-col items-center justify-center gap-4 text-center">
                                <div className="w-16 h-16 rounded-2xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center">
                                    <Loader2 size={28} className="text-cyan-300 animate-spin" />
                                </div>
                                <div className="w-full max-w-xs space-y-2">
                                    <div className="flex justify-between text-xs font-bold">
                                        <span className="text-cyan-300">{statusText || tr("Generating Crate Catalog")}</span>
                                        <span className="font-mono">{progress}%</span>
                                    </div>
                                    <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                                        <div
                                            className="h-full bg-cyan-400 transition-all duration-200"
                                            style={{ width: `${progress}%` }}
                                        />
                                    </div>
                                </div>
                            </div>
                        ) : pdfBlobUrl ? (
                            <iframe
                                ref={iframeRef}
                                src={`${pdfBlobUrl}#toolbar=1&navpanes=0`}
                                title={docTitle}
                                className="w-full h-full rounded-2xl border border-white/[0.12] bg-white shadow-2xl"
                            />
                        ) : (
                            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-white/50">
                                <BookOpen size={36} strokeWidth={1.25} />
                                <p className="text-xs">{tr("Click Refresh Preview to build the Crate Catalog.")}</p>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
};
