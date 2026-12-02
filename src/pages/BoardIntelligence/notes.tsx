// ─── Notes on a company's review (Board Filing Tracker + the company's Board Intelligence page) ─────────────────
//
// An Admin adds a note to a company: what is pending, an optional link (the proxy section it is about), and until when
// it lasts -- a date, or the company's next meeting result. The hourly filing tracker removes a note whose time is over.
// Every user sees notes; Admins and Analysts remove them; only Admins add them (the API checks the role). Who wrote a
// note is not shown.

import { useEffect, useState } from "react";
import { CalendarClock, ExternalLink, StickyNote, X } from "lucide-react";
import { axiosInstance } from "@/services";

export type BoardNote = {
  id: string;
  cik: string;
  company?: string | null;
  ticker?: string | null;
  text: string;
  link?: string | null;
  effective_until?: string | null;
  until_meeting?: boolean;
  /** ends when a new filing changes what the note is about (same title or person) */
  until_changed?: boolean;
  filing?: string | null;
  by?: string | null;
  created_at: string;
};

const NOTES_URL = "/api/board-intel/admin/notes";

/** The API's own message for a failed call. */
const why = (e: unknown) => {
  const err = e as { response?: { data?: { detail?: unknown } }; message?: string };
  return typeof err.response?.data?.detail === "string" ? err.response.data.detail : err.message || "Something went wrong";
};

/** Dates a note could last until, read from the company's saved filings (the API's notes.suggest). */
export type NoteSuggestions = {
  dates: { date: string; why: string }[];
  next_meeting: { date: string; last: string } | null;
};

export async function getSuggestions(cik: string, filing?: string): Promise<NoteSuggestions> {
  const q = `cik=${encodeURIComponent(cik)}&suggest=1${filing ? `&filing=${encodeURIComponent(filing)}` : ""}`;
  return (await axiosInstance.get<{ suggest: NoteSuggestions }>(`${NOTES_URL}?${q}`)).data.suggest;
}

export async function getNotes(cik: string): Promise<BoardNote[]> {
  return (await axiosInstance.get<{ notes: BoardNote[] }>(`${NOTES_URL}?cik=${encodeURIComponent(cik)}`)).data.notes || [];
}

export async function addNote(body: {
  cik: string; text: string; link?: string | null; effective_until?: string | null; until_meeting?: boolean; until_changed?: boolean;
  filing?: string | null; company?: string | null; ticker?: string | null;
}): Promise<BoardNote> {
  try {
    return (await axiosInstance.post<{ note: BoardNote }>(NOTES_URL, { action: "add", ...body })).data.note;
  } catch (e) {
    throw new Error(why(e));
  }
}

export async function deleteNote(cik: string, id: string): Promise<void> {
  try {
    await axiosInstance.post(NOTES_URL, { action: "delete", cik, id });
  } catch (e) {
    throw new Error(why(e));
  }
}

const day = (iso?: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }) : "";
};

/** "Until Feb 10, 2027", "Until the next meeting result", or both. */
export const lasts = (n: BoardNote) =>
  [n.until_changed ? "until a new filing changes it" : "", n.effective_until ? `until ${day(n.effective_until)}` : "",
   n.until_meeting ? "until the next meeting result" : ""]
    .filter(Boolean).join(" or ");

/** A list of notes; `onDelete` shows a remove button on each (Admins). */
export function NotesList({ notes, onDelete, compact }: {
  notes: BoardNote[]; onDelete?: (n: BoardNote) => void; compact?: boolean;
}) {
  if (!notes.length) return null;
  return (
    <ul className={`space-y-1.5 ${compact ? "" : "mt-2"}`}>
      {notes.map((n) => (
        <li key={n.id} className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[12.5px] text-gray-800">
          <StickyNote size={13} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <div className="whitespace-pre-line">{n.text}</div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11.5px] text-gray-500">
              <span className="inline-flex items-center gap-1"><CalendarClock size={11} aria-hidden="true" />{lasts(n)}</span>
              {n.link && (
                <a href={n.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[#931638] hover:underline">
                  Open link <ExternalLink size={11} aria-hidden="true" />
                </a>
              )}
            </div>
          </div>
          {onDelete && (
            <button type="button" onClick={() => onDelete(n)} title="Remove this note" aria-label="Remove this note"
                    className="rounded p-0.5 text-gray-400 hover:bg-amber-100 hover:text-gray-700">
              <X size={13} />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

const today = () => new Date().toISOString().slice(0, 10);

/** The "Add a note" form: text, an optional link (the filing's address offered), and until when it lasts. */
export function AddNoteForm({ cik, company, ticker, filing, filingUrl, onSaved, onCancel }: {
  cik: string; company?: string; ticker?: string; filing?: string; filingUrl?: string;
  onSaved: (n: BoardNote) => void; onCancel: () => void;
}) {
  const [text, setText] = useState("");
  const [withLink, setWithLink] = useState(false);
  const [link, setLink] = useState(filingUrl || "");
  const [mode, setMode] = useState<"changed" | "date" | "meeting">("changed");
  const [until, setUntil] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // the dates the filings already print, so nobody has to look them up; the form works the same without them
  const [hints, setHints] = useState<NoteSuggestions | null>(null);
  useEffect(() => {
    let live = true;
    getSuggestions(cik, filing).then((h) => {
      if (!live) return;
      setHints(h);
      setUntil((u) => u || h.dates[0]?.date || h.next_meeting?.date || "");
    }).catch(() => { /* suggestions are extra */ });
    return () => { live = false; };
  }, [cik, filing]);
  const pick = (d: string) => { setMode("date"); setUntil(d); };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const n = await addNote({
        cik, text, company, ticker, filing,
        link: withLink ? link.trim() || null : null,
        effective_until: mode === "date" ? until || null : null,
        until_meeting: mode === "meeting",
        until_changed: mode === "changed",
      });
      onSaved(n);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-2 w-[300px] max-w-full rounded-lg border border-gray-200 bg-white p-3 text-[13px] shadow-sm">
      <label className="block font-medium text-gray-700" htmlFor={`note-${cik}-${filing}`}>Note</label>
      <textarea id={`note-${cik}-${filing}`} value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={1000}
                placeholder="Write the note here (e.g. Akers becomes Chair at the 2027 Annual Meeting)"
                className="mt-1 w-full rounded-md border border-gray-200 px-2 py-1.5 focus:border-[#931638]/50 focus:outline-none focus:ring-2 focus:ring-[#931638]/15" />

      <label className="mt-2 flex items-center gap-2 text-gray-700">
        <input type="checkbox" checked={withLink} onChange={(e) => setWithLink(e.target.checked)} />
        Add a link (the proxy or filing this note is about)
      </label>
      {withLink && (
        <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://www.sec.gov/Archives/..." aria-label="Link"
               className="mt-1 w-full rounded-md border border-gray-200 px-2 py-1.5 focus:border-[#931638]/50 focus:outline-none focus:ring-2 focus:ring-[#931638]/15" />
      )}

      <div className="mt-2 font-medium text-gray-700">Effective till</div>
      <label className="mt-1 flex items-start gap-2 text-gray-700">
        <input type="radio" className="mt-1" name={`until-${cik}-${filing}`} checked={mode === "changed"} onChange={() => setMode("changed")} />
        <span>
          A new filing changes it
          <span className="block text-[11.5px] text-gray-500">Removed by itself when a filing updates the same role or person (e.g. a new CEO is appointed)</span>
        </span>
      </label>
      <label className="mt-1.5 flex items-start gap-2 text-gray-700">
        <input type="radio" className="mt-1" name={`until-${cik}-${filing}`} checked={mode === "meeting"} onChange={() => setMode("meeting")} />
        <span>
          The company's next meeting result
          <span className="block text-[11.5px] text-gray-500">No date needed: removed by itself when the meeting's vote results (8-K Item 5.07) are filed</span>
          {hints?.next_meeting && (
            <span className="block text-[11.5px] text-gray-500">
              Expected around {day(hints.next_meeting.date)} (last meeting {day(hints.next_meeting.last)})
            </span>
          )}
        </span>
      </label>
      <label className="mt-1.5 flex items-start gap-2 text-gray-700">
        <input type="radio" className="mt-1" name={`until-${cik}-${filing}`} checked={mode === "date"} onChange={() => setMode("date")} />
        <span>On a date</span>
      </label>
      {mode === "date" && (
        <input type="date" value={until} min={today()} onChange={(e) => setUntil(e.target.value)} aria-label="Effective till date"
               className="ml-6 mt-1 rounded-md border border-gray-200 px-2 py-1" />
      )}
      {!!(hints?.dates.length || hints?.next_meeting) && (
        <div className="ml-6 mt-1.5">
          <div className="text-[11px] font-medium uppercase tracking-wide text-gray-400">Dates from the filings</div>
          <ul className="mt-0.5 space-y-0.5">
            {hints!.dates.slice(0, 4).map((d) => (
              <li key={`${d.date}-${d.why}`}>
                <button type="button" onClick={() => pick(d.date)} title={d.why}
                        className={`text-left text-[11.5px] hover:underline ${mode === "date" && until === d.date ? "font-semibold text-[#931638]" : "text-gray-600"}`}>
                  {day(d.date)} — {d.why.length > 60 ? `${d.why.slice(0, 60)}…` : d.why}
                </button>
              </li>
            ))}
            {hints!.next_meeting && (
              <li>
                <button type="button" onClick={() => pick(hints!.next_meeting!.date)}
                        className={`text-left text-[11.5px] hover:underline ${mode === "date" && until === hints!.next_meeting!.date ? "font-semibold text-[#931638]" : "text-gray-600"}`}>
                  {day(hints!.next_meeting.date)} — expected next annual meeting (estimate)
                </button>
              </li>
            )}
          </ul>
        </div>
      )}

      {error && <div className="mt-2 rounded-md bg-red-50 px-2 py-1 text-red-700">{error}</div>}
      {!text.trim() && <div className="mt-2 text-[11.5px] text-gray-500">Write the note above to save it.</div>}
      {mode === "date" && !until && text.trim() && <div className="mt-2 text-[11.5px] text-gray-500">Pick the date, or choose "next meeting result".</div>}
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-md px-3 py-1.5 text-gray-600 hover:bg-gray-100">Cancel</button>
        <button type="button" onClick={save} disabled={saving || !text.trim() || (mode === "date" && !until)}
                className="rounded-md bg-[#931638] px-3 py-1.5 font-medium text-white hover:bg-[#7a1230] disabled:opacity-50">
          {saving ? "Saving…" : "Save note"}
        </button>
      </div>
    </div>
  );
}
