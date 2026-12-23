import { useEffect, useRef, useState } from 'react';
import { atom, useAtom, useAtomValue, useSetAtom } from 'jotai';
import { NotebookPen } from 'lucide-react';
import { userAtom } from '../lib/atoms';
import { tr } from '../lib/i18n';
import { islandCommandsEnabledAtom, useRegisterTools } from '../lib/toolRegistry';
import { fetchScriptWithTimeout, scriptBody } from '../lib/utils';
import { isFinanceRole } from '../features/core/miscViewTools';
import toast from '../features/onyxIsland/notify/toast';
import { Dialog, Field, Key, Textarea } from './ui';

const noteOpenAtom = atom(false);
/** Same limit as apps-script/Notes.gs. */
const MAX_CHARS = 4000;

/** The island's "New note" tool. The script accepts notes from the write roles only, the same four as money. */
export function useNoteTool(): void {
    const role = useAtomValue(userAtom)?.role;
    const islandOn = useAtomValue(islandCommandsEnabledAtom);
    const setOpen = useSetAtom(noteOpenAtom);
    useRegisterTools('notes', [{
        id: 'notes.new', moduleId: 'global', label: tr('New note'), title: tr('Save a note to Google Drive'),
        icon: NotebookPen, kind: 'action', group: tr('Notes'), order: 10, run: () => setOpen(true),
    }], islandOn && isFinanceRole(role));
}

/** Mounted once at the app root. The text stays in the dialog until Drive has it. */
export function NoteDialog() {
    const [open, setOpen] = useAtom(noteOpenAtom);
    const [text, setText] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const noteId = useRef('');

    useEffect(() => { if (open) { setError(''); noteId.current ||= crypto.randomUUID(); } }, [open]);
    if (!open) return null;

    const save = async () => {
        if (!text.trim() || busy) return;
        setBusy(true);
        setError('');
        try {
            const body = await scriptBody({ action: 'saveNote', id: noteId.current, text });
            const res = await fetchScriptWithTimeout({ method: 'POST', body }, body.length);
            const out = await res.json();
            if (out.status !== 'success') throw new Error(out.message || 'Drive refused the note');
            noteId.current = '';
            setText('');
            setOpen(false);
            toast.success(tr('Note saved in Google Drive'));
        } catch (err) {
            console.error('[Notes] save failed', err);
            setError(tr('The note was not saved. Your text is still here, try again.'));
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[100050]">
            <Dialog title={tr('New note')} onCancel={() => { if (!busy) setOpen(false); }}
                actions={<>
                    <Key disabled={busy} onClick={() => setOpen(false)}>{tr('Cancel')}</Key>
                    <Key variant="go" busy={busy} disabled={!text.trim()} onClick={save}>{tr('Save')}</Key>
                </>}>
                <Field label={tr('Note')} hint={tr('Saved in the Onyx Notes folder of Google Drive')} error={error || undefined}>
                    <Textarea data-autofocus rows={5} maxLength={MAX_CHARS} value={text} readOnly={busy}
                        onChange={(e) => { setText(e.target.value); noteId.current = crypto.randomUUID(); }}
                        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void save(); } }} />
                </Field>
            </Dialog>
        </div>
    );
}
