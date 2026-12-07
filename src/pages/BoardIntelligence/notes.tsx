// ─── Notes on a company's review (Board Filing Tracker + the company's Board Intelligence page) ─────────────────
//
// An Admin adds a note to a company: what is pending, an optional link (the proxy section it is about), and until when
// it lasts -- a date, or the company's next meeting result. The hourly filing tracker removes a note whose time is over.
// Every user sees notes; Admins and Analysts remove them; only Admins add them (the API checks the role). Who wrote a
// note is not shown.

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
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

/** The "Add a note" form: text, an optional link (the filing's address offered), and until when it lasts. One panel
 *  across the whole tracker row -- note | until when | dates and save -- stacked on a narrow screen. */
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

  const radio = (value: "changed" | "date" | "meeting", title: string, help: string, extra?: ReactNode) => (
    <label className={`flex cursor-pointer items-start gap-2 rounded-md border px-2.5 py-1.5 transition ${mode === value ? "border-[#931638]/40 bg-[#931638]/[0.04]" : "border-transparent hover:bg-gray-50"}`}>
      <input type="radio" className="mt-1 accent-[#931638]" name={`until-${cik}-${filing}`} checked={mode === value} onChange={() => setMode(value)} />
      <span className="min-w-0">
        <span className="text-gray-800">{title}</span>
        <span className="block text-[11.5px] leading-snug text-gray-500">{help}</span>
        {extra}
      </span>
    </label>
  );
  const chip = (selected: boolean) =>
    `rounded-full border px-2 py-0.5 text-[11.5px] ${selected ? "border-[#931638] bg-[#931638]/10 font-semibold text-[#931638]" : "border-gray-200 text-gray-600 hover:border-gray-300"}`;
  const heading = "text-[12px] font-semibold uppercase tracking-wide text-gray-500";

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-3 text-[13px] shadow-sm">
      <div className="grid gap-4 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1.15fr)_minmax(0,0.9fr)]">
        {/* what the note says */}
        <div>
          <label className={`block ${heading}`} htmlFor={`note-${cik}-${filing}`}>Note</label>
          <textarea id={`note-${cik}-${filing}`} value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={1000} autoFocus
                    placeholder="e.g. Akers becomes Chair at the 2027 Annual Meeting"
                    className="mt-1 w-full resize-y rounded-md border border-gray-200 px-2.5 py-1.5 focus:border-[#931638]/50 focus:outline-none focus:ring-2 focus:ring-[#931638]/15" />
          <label className="mt-1.5 flex items-center gap-2 text-[12.5px] text-gray-700">
            <input type="checkbox" className="accent-[#931638]" checked={withLink} onChange={(e) => setWithLink(e.target.checked)} />
            Add a link (the proxy or filing it is about)
          </label>
          {withLink && (
            <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://www.sec.gov/Archives/..." aria-label="Link"
                   className="mt-1 w-full rounded-md border border-gray-200 px-2.5 py-1.5 focus:border-[#931638]/50 focus:outline-none focus:ring-2 focus:ring-[#931638]/15" />
          )}
        </div>

        {/* until when */}
        <div>
          <div className={heading}>Effective till</div>
          <div className="mt-1 space-y-1">
            {radio("changed", "A new filing changes it", "Removed when a filing updates the same role or person")}
            {radio("meeting", "The next meeting result", "Removed when the vote results (8-K Item 5.07) are filed",
                   hints?.next_meeting
                     ? <span className="block text-[11.5px] text-gray-500">Expected around {day(hints.next_meeting.date)}</span>
                     : undefined)}
            {radio("date", "On a date", "Removed after the date you pick")}
          </div>
        </div>

        {/* dates and save */}
        <div className="flex flex-col">
          {mode === "date" && (
            <>
              <div className={heading}>Date</div>
              <input type="date" value={until} min={today()} onChange={(e) => setUntil(e.target.value)} aria-label="Effective till date"
                     className="mt-1 w-full rounded-md border border-gray-200 px-2 py-1.5" />
            </>
          )}
          {!!(hints?.dates.length || hints?.next_meeting) && (
            <div className={mode === "date" ? "mt-2" : ""}>
              <div className="text-[11px] font-medium uppercase tracking-wide text-gray-400">Dates from the filings</div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {hints!.dates.slice(0, 4).map((d) => (
                  <button key={`${d.date}-${d.why}`} type="button" onClick={() => pick(d.date)} title={d.why}
                          className={chip(mode === "date" && until === d.date)}>
                    {day(d.date)}
                  </button>
                ))}
                {hints!.next_meeting && (
                  <button type="button" onClick={() => pick(hints!.next_meeting!.date)}
                          title="Expected next annual meeting (an estimate: last meeting + 1 year)"
                          className={chip(mode === "date" && until === hints!.next_meeting!.date)}>
                    {day(hints!.next_meeting.date)} · next meeting (est.)
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="mt-auto pt-3">
            {error && <div className="mb-2 rounded-md bg-red-50 px-2 py-1 text-[12px] text-red-700">{error}</div>}
            {mode === "date" && !until && text.trim() && <div className="mb-2 text-[11.5px] text-gray-500">Pick a date, or choose another option.</div>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={onCancel} className="rounded-md px-3 py-1.5 text-gray-600 hover:bg-gray-100">Cancel</button>
              <button type="button" onClick={save} disabled={saving || !text.trim() || (mode === "date" && !until)}
                      title={!text.trim() ? "Write the note first" : undefined}
                      className="rounded-md bg-[#931638] px-3 py-1.5 font-medium text-white hover:bg-[#7a1230] disabled:opacity-50">
                {saving ? "Saving…" : "Save note"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
