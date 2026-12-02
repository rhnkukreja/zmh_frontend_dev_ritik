// ─── "Notes (n)" on the right of the dashboard's "Company › Board Intelligence" bar ────────────────────────────────
//
// Every user, and only when the company has notes in force (added on the Board Filing Tracker). A click opens a small
// window with the notes; Admins and Analysts can remove one there.

import { useEffect, useRef, useState } from "react";
import { StickyNote } from "lucide-react";
import { useAppSelector } from "@/stores/hooks";
import { RootState } from "@/stores/store";
import { resolveCompany } from "./index";
import { BoardNote, NotesList, deleteNote, getNotes } from "./notes";

export default function BoardNotesButton({ ticker, name }: { ticker?: string | null; name?: string | null }) {
  const { user } = useAppSelector((state: RootState) => state.authentiction);
  const role = (user?.user_type || "").trim().toLowerCase();
  const staff = role === "admin" || role === "analyst";
  const [notes, setNotes] = useState<BoardNote[]>([]);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setNotes([]);
    setOpen(false);
    if (!ticker) return;
    let live = true;
    resolveCompany(ticker, name || "")
      .then((hit) => (hit ? getNotes(hit.cik) : []))
      .then((n) => { if (live) setNotes(n); })
      .catch(() => { /* notes are extra: the page works without them */ });
    return () => { live = false; };
  }, [ticker, name]);

  // a click outside the window, or Esc, closes it
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onClick); document.removeEventListener("keydown", onKey); };
  }, [open]);

  if (!notes.length) return null;

  const remove = async (n: BoardNote) => {
    if (!window.confirm("Remove this note?")) return;
    try {
      await deleteNote(n.cik, n.id);
      setNotes((all) => all.filter((x) => x.id !== n.id));
    } catch (e) {
      window.alert((e as Error).message);
    }
  };

  return (
    <div ref={boxRef} className="relative">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="dialog"
              title="Notes on this company"
              className="flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[12.5px] font-medium text-amber-800 hover:bg-amber-100">
        <StickyNote size={13} aria-hidden="true" /> Notes ({notes.length})
      </button>
      {open && (
        <div role="dialog" aria-label="Notes"
             className="absolute right-0 top-full z-40 mt-2 w-[380px] max-w-[90vw] rounded-lg border border-gray-200 bg-white p-3 shadow-lg">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-[12px] font-semibold uppercase tracking-wide text-gray-500">Notes</span>
          </div>
          <NotesList notes={notes} compact onDelete={staff ? remove : undefined} />
        </div>
      )}
    </div>
  );
}
