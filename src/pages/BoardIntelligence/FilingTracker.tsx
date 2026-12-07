// ─── Board Filing Tracker (/board-filing-tracker, Admins and Analysts) ──────────────────────────────
//
// Every 8-K Item 5.02 / 5.07 and proxy statement the filing tracker has recorded for the companies with
// Board Intelligence, and whether each board was updated from it. A page of its own, outside the
// dashboard. Status tiles count the filings and filter by status; a search and a filing-type filter
// narrow the table.

import { Fragment, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle, CheckCircle2, Clock, ExternalLink, FileText, Inbox, MinusCircle, RefreshCw, Search, StickyNote, XCircle,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { axiosInstance } from "@/services";
import { useAppSelector } from "@/stores/hooks";
import { RootState } from "@/stores/store";
import { AddNoteForm, BoardNote, NotesList, deleteNote } from "./notes";
import { BoardIntelPanel } from "./index";

type FilingRow = {
  cik?: string;
  accession?: string;
  company: string;
  ticker: string;
  kind: string;
  filed: string;
  says: string;
  status: string;
  updated_at: string | null;
  url: string;
  detail: string;
};

/** A board waiting for its shareholder vote: the new proxy's board, shown to clients only after the vote. */
type PendingRow = {
  cik: string; company: string; ticker: string; proxy_date: string | null; meeting_date: string | null;
  created_at: string | null;
  summary: { joining: string[]; leaving: string[]; board_now: number; board_after: number;
             roles: Record<string, { now: string | null; after: string | null }> } | null;
};

const ROLE_NAMES: Record<string, string> = { chair_of_board: "Chair", ceo: "CEO", lead_independent_director: "Lead Independent Director" };

/** The standalone Board Intelligence page for one company, by its SEC number; `preview`: the board after the vote. */
const boardLink = (r: PendingRow, preview = false) =>
  `/board-intelligence?cik=${encodeURIComponent(r.cik)}&ticker=${encodeURIComponent(r.ticker || "")}` +
  `&name=${encodeURIComponent(r.company || "")}${preview ? "&preview=pending" : ""}`;

/** A window over the tracker with one company's board: after the vote (preview) or the current one. Esc closes it. */
function PreviewWindow({ row, onClose }: { row: PendingRow; onClose: () => void }) {
  const [after, setAfter] = useState(true);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 md:p-8" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`${row.company}: board preview`}
           className="flex max-h-[92vh] w-full max-w-[1300px] flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
           onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex flex-wrap items-center gap-3 border-b border-gray-200 px-5 py-3">
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold text-gray-900">{row.company} {row.ticker && <span className="font-mono text-[12px] text-gray-500">{row.ticker}</span>}</div>
            <div className="text-[12px] text-gray-500">Meeting {day(row.meeting_date) || "date not found"} · proxy of {day(row.proxy_date)}</div>
          </div>
          <div className="flex rounded-lg border border-gray-200 p-0.5 text-[12.5px]">
            {([[true, "After the vote"], [false, "Current board"]] as const).map(([v, label]) => (
              <button key={label} type="button" onClick={() => setAfter(v)} aria-pressed={after === v}
                      className={`rounded-md px-3 py-1 font-medium ${after === v ? "bg-[#931638] text-white" : "text-gray-600 hover:bg-gray-100"}`}>{label}</button>
            ))}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-800">
            <XCircle size={18} />
          </button>
        </div>
        <div className="overflow-auto p-5">
          <BoardIntelPanel key={String(after)} company={{ cik: row.cik, ticker: row.ticker, name: row.company }} autoStart={false}
                           pendingPreview={after} onExitPreview={() => setAfter(false)} />
        </div>
      </div>
    </div>
  );
}

/** "Pending boards": each board waiting for its shareholder vote, what the vote would change, and a preview window. */
function PendingTable({ rows, loading }: { rows: PendingRow[]; loading: boolean }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState<PendingRow | null>(null);
  return (
    <div className="mt-4 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
      <p className="border-b border-gray-100 px-4 py-2.5 text-[12.5px] text-gray-500">
        A new proxy only announces the candidates. Its board waits here until the meeting's vote results (8-K Item 5.07)
        are filed, then replaces the current board automatically. Clients see the current board until then.
      </p>
      <div className="max-h-[calc(100vh-370px)] overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 bg-gray-50 text-left text-[12px] uppercase tracking-wide text-gray-500">
            <tr>
              {["Company", "Proxy filed", "Meeting", "What the vote would change", ""].map((h, i) => (
                <th key={i} className="whitespace-nowrap border-b border-gray-200 px-4 py-3 font-semibold">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map((r) => {
              const s = r.summary;
              return (
                <tr key={r.cik} className="align-top transition hover:bg-gray-50/80">
                  <td className="px-4 py-3">
                    <button type="button" onClick={() => navigate(boardLink(r))} title={`Open ${r.company}'s Board Intelligence`}
                            className="text-left font-semibold text-gray-900 hover:text-[#931638] hover:underline">{r.company}</button>
                    {r.ticker && <span className="mt-1 inline-block rounded bg-gray-100 px-1.5 py-0.5 font-mono text-[11.5px] font-semibold text-gray-700">{r.ticker}</span>}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-gray-700">{day(r.proxy_date)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-gray-700">{day(r.meeting_date) || <span className="text-gray-400">not found in the proxy</span>}</td>
                  <td className="min-w-[320px] px-4 py-3 text-gray-700">
                    {s ? (
                      <ul className="space-y-0.5 text-[13px]">
                        <li>Board {s.board_now} → {s.board_after}</li>
                        {!!s.joining.length && <li><span className="font-medium text-green-700">Joining:</span> {s.joining.join(", ")}</li>}
                        {!!s.leaving.length && <li><span className="font-medium text-red-700">Leaving:</span> {s.leaving.join(", ")}</li>}
                        {Object.entries(s.roles || {}).map(([k, v]) => (
                          <li key={k}><span className="font-medium">{ROLE_NAMES[k] || k}:</span> {v.now || "none"} → {v.after || "none"}</li>
                        ))}
                        {!s.joining.length && !s.leaving.length && !Object.keys(s.roles || {}).length && <li className="text-gray-500">Same directors and titles</li>}
                      </ul>
                    ) : <span className="text-gray-400">—</span>}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {r.cik && (
                      <button type="button" onClick={() => setOpen(r)}
                              className="whitespace-nowrap rounded-md border border-gray-200 px-2 py-1 text-[12.5px] font-medium text-[#931638] hover:border-[#931638]/40 hover:bg-[#931638]/5">
                        Preview board
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr><td colSpan={5} className="px-4 py-14 text-center text-gray-500">{loading ? "Loading…" : "No board is waiting for a shareholder vote."}</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {open && <PreviewWindow row={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

type TrackerState = {
  checked_at: string | null; rows: FilingRow[];
  pending?: PendingRow[]; pending_error?: string;
  /** every company's notes still in force (notes.tsx) */
  notes?: BoardNote[]; notes_error?: string;
};

const CLAMP_CHARS = 220;   // longer than this: four lines shown, the rest behind "See more"

/** Long text shown as its first four lines with a "See more" / "See less" link, so the table stays readable. */
function ClampText({ text, className }: { text: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const long = (text || "").length > CLAMP_CHARS;
  return (
    <div className={className}>
      <div style={long && !open ? { display: "-webkit-box", WebkitLineClamp: 4, WebkitBoxOrient: "vertical", overflow: "hidden" } : undefined}>
        {text}
      </div>
      {long && (
        <button type="button" onClick={() => setOpen(!open)} className="mt-0.5 text-[12px] font-medium text-[#931638] hover:underline">
          {open ? "See less" : "See more"}
        </button>
      )}
    </div>
  );
}

/** The company's name, opening its Board Intelligence page (the dashboard selects the company from ?ticker=). */
function CompanyLink({ company, ticker }: { company: string; ticker?: string | null }) {
  const navigate = useNavigate();
  if (!ticker) return <div className="font-semibold text-gray-900">{company}</div>;
  return (
    <button type="button" title={`Open ${company}'s Board Intelligence`}
            onClick={() => navigate(`/?ticker=${encodeURIComponent(ticker)}`, { state: { activeTab: "board-intel" } })}
            className="text-left font-semibold text-gray-900 hover:text-[#931638] hover:underline">
      {company}
    </button>
  );
}

const BRAND = "#931638";

/** Each status: its icon, and the colours of its tile and pill. */
const STATUS: Record<string, { icon: LucideIcon; pill: string; tile: string }> = {
  "Updated": { icon: CheckCircle2, pill: "bg-green-50 text-green-700 ring-green-200", tile: "bg-green-50 text-green-700" },
  "Not updated (in queue)": { icon: Clock, pill: "bg-blue-50 text-blue-700 ring-blue-200", tile: "bg-blue-50 text-blue-700" },
  "No board change": { icon: MinusCircle, pill: "bg-slate-50 text-slate-600 ring-slate-200", tile: "bg-slate-100 text-slate-600" },
  "Needs review": { icon: AlertTriangle, pill: "bg-amber-50 text-amber-800 ring-amber-200", tile: "bg-amber-50 text-amber-700" },
  "Failed": { icon: XCircle, pill: "bg-red-50 text-red-700 ring-red-200", tile: "bg-red-50 text-red-700" },
};
const STATUSES = Object.keys(STATUS);

/** The filing filters: by the item a filing reports, or a proxy statement. */
const FILING_TYPES = [
  { key: "all", label: "All filings", test: () => true },
  { key: "502", label: "Item 5.02 · board & officers", test: (r: FilingRow) => r.kind.includes("5.02") },
  { key: "507", label: "Item 5.07 · vote results", test: (r: FilingRow) => r.kind.includes("5.07") },
  { key: "proxy", label: "Proxy statements", test: (r: FilingRow) => r.kind === "Proxy" },
  // not a filing filter: the boards waiting for their shareholder vote (a table of its own)
  { key: "pending", label: "Pending boards", test: () => false },
] as const;


const day = (iso: string | null) => {
  if (!iso) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m
    ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
        .toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" })
    : iso;
};

const dateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "";

/** "8-K/A 5.02, 5.07" -> form "8-K/A", items ["5.02", "5.07"]; "Proxy" -> form "DEF 14A". Pure. */
const filingParts = (kind: string) => {
  if (kind === "Proxy") return { form: "DEF 14A", items: [] as string[] };
  const [form, ...rest] = kind.split(" ");
  return { form, items: rest.join(" ").split(",").map((s) => s.trim()).filter(Boolean) };
};

/** Admins and Analysts: the Django API checks the login's role, then passes the call to FastAPI. */
async function getFilings(): Promise<TrackerState> {
  return (await axiosInstance.get<TrackerState>("/api/board-intel/admin/filings")).data;
}

function StatusPill({ status }: { status: string }) {
  const s = STATUS[status];
  const Icon = s?.icon || Clock;
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${s?.pill || ""}`}>
      <Icon size={13} aria-hidden="true" />{status}
    </span>
  );
}

function StatusTile({ label, count, icon: Icon, tone, on, onClick }: {
  label: string; count: number; icon: LucideIcon; tone: string; on: boolean; onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
            className={`flex items-center gap-3 rounded-xl border bg-white p-4 text-left shadow-sm transition hover:shadow ${
              on ? "border-[#931638] ring-2 ring-[#931638]/20" : "border-gray-200"}`}>
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${tone}`}><Icon size={18} aria-hidden="true" /></span>
      <span className="min-w-0">
        <span className="block text-2xl font-semibold leading-none text-gray-900">{count}</span>
        <span className="mt-1 block text-[12.5px] text-gray-600">{label}</span>
      </span>
    </button>
  );
}

export default function FilingTracker() {
  const { user } = useAppSelector((state: RootState) => state.authentiction);
  const userType = (user?.user_type || "").trim();
  const isAdmin = userType.toLowerCase() === "admin";
  const isStaff = isAdmin || userType.toLowerCase() === "analyst";
  const [data, setData] = useState<TrackerState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [type, setType] = useState<(typeof FILING_TYPES)[number]["key"]>("all");
  const [query, setQuery] = useState("");
  const onPending = type === "pending";
  const pendingRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.pending || []).filter((r) => !q || (r.company || "").toLowerCase().includes(q) || (r.ticker || "").toLowerCase().includes(q));
  }, [data, query]);
  /** the row whose "Add a note" form is open */
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const rowKey = (r: FilingRow) => `${r.url}-${r.kind}`;

  /** Each note shown on the row of the filing it was written for; one whose filing has no row, on the company's
   *  newest row. */
  const notesByRow = useMemo(() => {
    const out: Record<string, BoardNote[]> = {};
    const all = data?.rows || [];
    for (const n of data?.notes || []) {
      const row = all.find((r) => r.cik === n.cik && n.filing && r.accession === n.filing) || all.find((r) => r.cik === n.cik);
      if (row) (out[rowKey(row)] ||= []).push(n);
    }
    return out;
  }, [data]);

  const removeNote = async (n: BoardNote) => {
    if (!window.confirm("Remove this note?")) return;
    try {
      await deleteNote(n.cik, n.id);
      setData((d) => (d ? { ...d, notes: (d.notes || []).filter((x) => x.id !== n.id) } : d));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const load = () => {
    setLoading(true);
    setError(null);
    getFilings()
      .then(setData)
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (isStaff) load();
  }, [isStaff]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const r of data?.rows || []) out[r.status] = (out[r.status] || 0) + 1;
    return out;
  }, [data]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const test = FILING_TYPES.find((t) => t.key === type)!.test;
    return (data?.rows || []).filter((r) => (!status || r.status === status) && test(r)
      && (!q || r.company.toLowerCase().includes(q) || r.ticker.toLowerCase().includes(q)));
  }, [data, status, type, query]);


  if (!isStaff) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 p-6 text-sm text-gray-600">
        This page is for Admins and Analysts only.
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900">
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-4 px-6 py-5">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl text-white" style={{ background: BRAND }}>
            <FileText size={20} aria-hidden="true" />
          </span>
          <div className="min-w-[240px] flex-1">
            <h1 className="text-xl font-semibold">Board Filing Tracker</h1>
            <p className="text-[13px] text-gray-600">
              8-K Item 5.02 / 5.07 filings and proxy statements of the companies with Board Intelligence, and whether each
              board was updated from them.
            </p>
          </div>
          <div className="flex items-center gap-3">
            {data?.checked_at && <span className="text-[12.5px] text-gray-500">Last checked {dateTime(data.checked_at)}</span>}
            <button type="button" onClick={load} disabled={loading}
                    className="flex items-center gap-2 rounded-lg border border-[#931638]/30 bg-white px-3 py-2 text-sm font-medium text-[#931638] hover:bg-[#931638]/5 disabled:opacity-50">
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} aria-hidden="true" /> Reload
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] px-6 py-6">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          <StatusTile label="All filings" count={data?.rows.length || 0} icon={Inbox} tone="bg-[#931638]/10 text-[#931638]"
                      on={!status} onClick={() => setStatus(null)} />
          {STATUSES.map((s) => (
            <StatusTile key={s} label={s} count={counts[s] || 0} icon={STATUS[s].icon} tone={STATUS[s].tile}
                        on={status === s} onClick={() => setStatus(status === s ? null : s)} />
          ))}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <div className="relative w-full max-w-xs">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden="true" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search company or ticker"
                   aria-label="Search company or ticker"
                   className="w-full rounded-lg border border-gray-200 bg-white py-2 pl-9 pr-3 text-sm focus:border-[#931638]/50 focus:outline-none focus:ring-2 focus:ring-[#931638]/15" />
          </div>
          <div className="flex flex-wrap gap-1 rounded-lg border border-gray-200 bg-white p-1">
            {FILING_TYPES.map((t) => (
              <button key={t.key} type="button" onClick={() => setType(t.key)} aria-pressed={type === t.key}
                      className={`rounded-md px-3 py-1.5 text-[13px] font-medium transition ${
                        type === t.key ? "bg-[#931638] text-white" : "text-gray-600 hover:bg-gray-100"}`}>
                {t.label}
              </button>
            ))}
          </div>
          <span className="ml-auto text-[13px] text-gray-500">
            {onPending ? `${pendingRows.length} board${pendingRows.length === 1 ? "" : "s"} waiting for a vote` : `${rows.length} of ${data?.rows.length || 0} filings`}
          </span>
        </div>

        {error && <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        {data?.notes_error && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{data.notes_error}</div>
        )}

        {onPending ? <PendingTable rows={pendingRows} loading={loading} /> : (
        <div className="mt-4 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
          <div className="max-h-[calc(100vh-330px)] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-gray-50 text-left text-[12px] uppercase tracking-wide text-gray-500">
                <tr>
                  {["Company", "Filing", "Filed on", "What it says", "Status", "Updated on", ""].map((h, i) => (
                    <th key={i} className="whitespace-nowrap border-b border-gray-200 px-4 py-3 font-semibold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((r) => {
                  const { form, items } = filingParts(r.kind);
                  const noteOpen = isStaff && !!r.cik && noteFor === rowKey(r);
                  return (
                    <Fragment key={rowKey(r)}>
                    <tr className={`align-top transition ${noteOpen ? "bg-[#931638]/[0.03]" : "hover:bg-gray-50/80"}`}>
                      <td className="min-w-[200px] px-4 py-3">
                        <CompanyLink company={r.company} ticker={r.ticker} />
                        {r.ticker && (
                          <span className="mt-1 inline-block rounded bg-gray-100 px-1.5 py-0.5 font-mono text-[11.5px] font-semibold text-gray-700">{r.ticker}</span>
                        )}
                        <NotesList notes={notesByRow[rowKey(r)] || []} onDelete={isStaff ? removeNote : undefined} />
                        {isStaff && r.cik && noteFor !== rowKey(r) && (
                          <button type="button" onClick={() => setNoteFor(rowKey(r))}
                                  className="mt-1.5 flex items-center gap-1 text-[12px] font-medium text-[#931638] hover:underline">
                            <StickyNote size={12} aria-hidden="true" /> Add a note
                          </button>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className="rounded-md border border-gray-200 bg-white px-2 py-0.5 text-[12px] font-semibold text-gray-800">{form}</span>
                        {items.map((it) => (
                          <span key={it} className="ml-1 rounded-md bg-[#931638]/10 px-2 py-0.5 text-[12px] font-semibold text-[#931638]">{it}</span>
                        ))}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-gray-700">{day(r.filed)}</td>
                      <td className="min-w-[280px] px-4 py-3 text-gray-700"><ClampText text={r.says} /></td>
                      <td className="min-w-[170px] px-4 py-3">
                        <StatusPill status={r.status} />
                        {(r.status === "Needs review" || r.status === "Failed") && r.detail && (
                          <ClampText text={r.detail} className="mt-1.5 max-w-[320px] text-xs text-gray-600" />
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-gray-600">{dateTime(r.updated_at) || <span className="text-gray-300">—</span>}</td>
                      <td className="px-4 py-3 text-right">
                        <a href={r.url} target="_blank" rel="noopener noreferrer" title="Open the filing on SEC.gov"
                           className="inline-flex items-center gap-1 rounded-md border border-gray-200 px-2 py-1 text-[12.5px] font-medium text-[#931638] hover:border-[#931638]/40 hover:bg-[#931638]/5">
                          SEC <ExternalLink size={12} aria-hidden="true" />
                        </a>
                      </td>
                    </tr>
                    {/* the note form: its own row across every column, under the filing it is about -- not squeezed
                        into the company cell, which left the rest of the row empty (Dec 2026) */}
                    {noteOpen && (
                      <tr className="bg-[#931638]/[0.03]">
                        <td colSpan={7} className="px-4 pb-4 pt-0">
                          <AddNoteForm cik={r.cik!} company={r.company} ticker={r.ticker} filing={r.accession} filingUrl={r.url}
                                       onCancel={() => setNoteFor(null)}
                                       onSaved={(n) => {
                                         setNoteFor(null);
                                         setData((d) => (d ? { ...d, notes: [...(d.notes || []), n] } : d));
                                       }} />
                        </td>
                      </tr>
                    )}
                    </Fragment>
                  );
                })}
                {!rows.length && (
                  <tr>
                    <td colSpan={7} className="px-4 py-14 text-center text-gray-500">
                      {loading ? "Loading…" : data?.rows.length ? "No filings match these filters." : "No filings recorded yet."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
        )}
      </main>
    </div>
  );
}
