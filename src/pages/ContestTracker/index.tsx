import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import Button from "@/components/Base/Button";
import Lucide from "@/components/Base/Lucide";
import { useAppSelector } from "@/stores/hooks";
import { RootState } from "@/stores/store";
import { getCreatorEmail } from "@/utils/currentUser";
import {
  AdvisorSide,
  Contest,
  ContestDetail,
  ContestDocument,
  ContestStatus,
  ContestSummary,
  OtherActivist,
  SourcedPoint,
  DOCUMENT_TYPES,
  DocumentType,
  contestTrackerService as api,
} from "@/services/contestTracker";

// Contest Tracker (Proxy Contests menu). One contest = a target company, ONE activist, ONE
// proxy season. The backend finds contests from 13D / DFAN14A filings (status "proposed"),
// or an analyst creates one here or from the Activist Campaigns page; while "monitoring",
// every DFAN14A (activist) and DEFA14A (company) is collected, classified and proposed here.
// An analyst approves, removes or retypes each document. Every document left out is listed
// with its reason. All of it is stored by the backend in S3.

const THEME_MAROON = "#8b1828";
const COMPANY_BLUE = "#3b82f6";
// After "Collect now" / approving a contest, the list is re-read this often until the
// collection reports back, for at most POLL_LIMIT_MS.
const POLL_MS = 15000;
const POLL_LIMIT_MS = 20 * 60 * 1000;

const STATUS_TABS: Array<{ key: ContestStatus | "all"; label: string }> = [
  { key: "monitoring", label: "Monitoring" },
  { key: "proposed", label: "Proposed" },
  { key: "closed", label: "Closed" },
  { key: "rejected", label: "Rejected" },
  { key: "all", label: "All" },
];

const STATUS_STYLE: Record<ContestStatus, string> = {
  monitoring: "bg-emerald-50 text-emerald-700 border-emerald-200",
  proposed: "bg-amber-50 text-amber-700 border-amber-200",
  closed: "bg-slate-100 text-slate-600 border-slate-200",
  rejected: "bg-rose-50 text-rose-700 border-rose-200",
};

const fmtDate = (v?: string | null) => {
  if (!v) return "—";
  const d = new Date(v.length === 10 ? `${v}T00:00:00` : v);
  return isNaN(d.getTime()) ? v : d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
};

// Proxy advisor verdicts: the side colours of the page; Split and the two flagged kinds apart.
const ADVISOR_STYLE: Record<AdvisorSide, string> = {
  Management: "border-blue-200 bg-blue-50 text-blue-800",
  Activist: "border-rose-200 bg-rose-50 text-[#8b1828]",
  Split: "border-violet-200 bg-violet-50 text-violet-800",
  "Withhold only": "border-amber-300 bg-amber-50 text-amber-800",
  Unclear: "border-slate-300 bg-slate-100 text-slate-700",
};

const activistsOf = (c: Contest) =>
  c.activists?.length ? c.activists : [{ name: c.activist_name, ciks: c.activist_ciks || [], website: c.activist_website }];

// 'Blackwells Capital LLC' -> 'Blackwells': the label an activist's documents carry when a contest has several
const shortName = (name?: string | null) => {
  const stop = new Set(["lp", "llc", "inc", "ltd", "fund", "the", "co", "corp", "management", "capital", "partners", "group"]);
  const word = (name || "").replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).find((w) => w.length > 1 && !stop.has(w.toLowerCase()));
  return word ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : name || "";
};

const fmtDateTime = (v?: string | null) => {
  if (!v) return "never";
  const d = new Date(v);
  return isNaN(d.getTime()) ? v : d.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
};

const StatusPill = ({ status }: { status: ContestStatus }) => (
  <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium capitalize ${STATUS_STYLE[status]}`}>
    {status}
  </span>
);

// ─── New contest modal ──────────────────────────────────────────────────────────────────

const NewContestModal = ({ onClose, onCreated }: { onClose: () => void; onCreated: (c: Contest) => void }) => {
  const { user } = useAppSelector((s: RootState) => s.authentiction);
  const [company, setCompany] = useState("");
  const [activist, setActivist] = useState("");
  const [activistCik, setActivistCik] = useState("");
  const [website, setWebsite] = useState("");
  const [startDate, setStartDate] = useState("");
  const [agmDate, setAgmDate] = useState("");
  const [season, setSeason] = useState("");
  const [saving, setSaving] = useState(false);
  const canSave = company.trim().length > 0 && activist.trim().length >= 2 && !saving;

  const save = async () => {
    setSaving(true);
    try {
      const r = await api.createContest({
        company: company.trim(),
        activist_name: activist.trim(),
        activist_cik: activistCik.trim() || undefined,
        activist_website: website.trim() || undefined,
        start_date: startDate || undefined,
        agm_date: agmDate || undefined,
        season_year: season ? Number(season) : undefined,
        created_by: getCreatorEmail(user),
      });
      const joined = (r.contest.activists?.length || 1) > 1;
      toast.success(
        joined
          ? `${r.contest.company_name} already has a contest for this meeting; ${activist.trim()} was added to it.`
          : r.collecting
            ? "Contest created. Its documents are being collected; they appear here in a few minutes."
            : "Contest created. Another collection is running; press Collect now in a few minutes."
      );
      onCreated(r.contest);
    } catch {
      // the axios interceptor already showed the error
    } finally {
      setSaving(false);
    }
  };

  const field = "w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none";
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-lg rounded-lg bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold" style={{ color: THEME_MAROON }}>New contest</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600" aria-label="Close">
            <Lucide icon="X" className="h-5 w-5" />
          </button>
        </div>
        <div className="space-y-3">
          <label className="block text-sm">
            <span className="font-medium text-slate-700">Company ticker or SEC CIK *</span>
            <input className={field} value={company} onChange={(e) => setCompany(e.target.value)} placeholder="MTN" />
          </label>
          <label className="block text-sm">
            <span className="font-medium text-slate-700">Activist name *</span>
            <input className={field} value={activist} onChange={(e) => setActivist(e.target.value)} placeholder="Oasis Management" />
            <span className="text-xs text-slate-500">As it files with the SEC; the activist's filings are matched by this name until its CIK is learnt.</span>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Activist SEC CIK</span>
              <input className={field} value={activistCik} onChange={(e) => setActivistCik(e.target.value)} placeholder="optional" />
            </label>
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Activist website</span>
              <input className={field} value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="optional, https://…" />
            </label>
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Contest started</span>
              <input type="date" className={field} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              <span className="text-xs text-slate-500">Documents from 30 days before. Today if empty.</span>
            </label>
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Annual meeting date</span>
              <input type="date" className={field} value={agmDate} onChange={(e) => setAgmDate(e.target.value)} />
            </label>
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Proxy season</span>
              <input className={field} value={season} onChange={(e) => setSeason(e.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="auto" />
              <span className="text-xs text-slate-500">Next year when it starts in July or later.</span>
            </label>
          </div>
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="outline-secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!canSave} onClick={save}>
            {saving ? "Creating…" : "Create and collect"}
          </Button>
        </div>
      </div>
    </div>
  );
};

// ─── Documents ──────────────────────────────────────────────────────────────────────────

type DocAction = (doc: ContestDocument, body: Parameters<typeof api.editDocument>[2]) => Promise<void>;
type DocTab = "review" | "approved" | "excluded" | "removed";

const DOC_TABS: Array<{ key: DocTab; label: string; help: string }> = [
  {
    key: "review",
    label: "To review",
    help: "Documents the system found for this contest. Check the type, open the PDF, then Approve the ones to keep or Remove the rest.",
  },
  {
    key: "approved",
    label: "Approved",
    help: "The contest's final document list. Their PDFs are stored, and their type and file name no longer change.",
  },
  {
    key: "excluded",
    label: "Left out",
    help: "Documents the system decided are not needed (proxy statements, vote reminders, duplicates…), with the reason. Use Keep it if one was wrong.",
  },
  {
    key: "removed",
    label: "Removed",
    help: "Documents an analyst removed. Restore puts one back in To review.",
  },
];

const SideTag = ({ side, who }: { side: "Activist" | "Company"; who?: string | null }) => (
  <span className="inline-flex items-center gap-1.5 text-xs font-medium"
    style={{ color: side === "Activist" ? THEME_MAROON : COMPANY_BLUE }}>
    <span className="h-2 w-2 rounded-full" style={{ background: side === "Activist" ? THEME_MAROON : COMPANY_BLUE }} />
    {side === "Activist" && who ? <span title={who}>{shortName(who)}</span> : side}
  </span>
);

const DocumentRow = ({
  doc,
  tab,
  canEdit,
  busy,
  onAction,
  onView,
  several,
}: {
  doc: ContestDocument;
  tab: DocTab;
  canEdit: boolean;
  busy: boolean;
  onAction: DocAction;
  onView: (doc: ContestDocument) => void;
  several?: boolean;   // the contest has more than one activist: say whose
}) => {
  const [open, setOpen] = useState(false);
  const flagged = tab === "review" && !!doc.needs_review;
  const notSec = !!doc.source && doc.source !== "sec";
  const title = doc.title || (doc.document_type ? `${doc.document_type} (no title)` : "Untitled document");
  const cell = "px-3 py-2.5 align-middle";
  return (
    <>
      <tr className="border-t border-slate-100 hover:bg-slate-50/70">
        <td className={`${cell} whitespace-nowrap text-sm tabular-nums text-slate-600`}>{fmtDate(doc.document_date)}</td>
        <td className={`${cell} whitespace-nowrap`}><SideTag side={doc.side} who={several ? doc.activist : null} /></td>
        <td className={`${cell} w-48`}>
          {tab === "review" && canEdit ? (
            <select
              className={`w-full rounded-md border px-2 py-1 text-sm ${doc.document_type ? "border-slate-300" : "border-amber-400 bg-amber-50"}`}
              value={doc.document_type || ""}
              disabled={busy}
              onChange={(e) => onAction(doc, { document_type: e.target.value as DocumentType | "Presentation" })}
            >
              {!doc.document_type && <option value="">Choose type…</option>}
              <optgroup label="Presentation (deck)">
                <option value="Presentation">Presentation – Main/Supp. by date</option>
                <option value="Main Deck">Main Deck</option>
                <option value="Supplemental Deck">Supplemental Deck</option>
              </optgroup>
              <optgroup label="Other">
                {DOCUMENT_TYPES.filter((t) => !t.endsWith("Deck")).map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </optgroup>
            </select>
          ) : (
            <span className="text-sm text-slate-700">{doc.document_type || "—"}</span>
          )}
          {doc.document_type?.endsWith("Deck") && doc.status !== "approved" && (
            <div className="mt-0.5 text-[10px] text-slate-400"
              title={doc.type_set_by_analyst
                ? "An analyst chose Main or Supplemental; it no longer changes by date."
                : `The first ${doc.side.toLowerCase()} deck by date is the Main Deck; later ones are Supplemental.`}>
              {doc.type_set_by_analyst ? "pinned by analyst" : "Main/Supp. by date"}
            </div>
          )}
        </td>
        <td className={`${cell} min-w-0`}>
          <div className="flex items-center gap-2">
            <span className="truncate text-sm font-medium text-slate-800" title={title}>{title}</span>
            {notSec && (
              <span className="shrink-0 rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-800"
                title="Found outside SEC; checked against the SEC filings, so a copy of one is left out as its duplicate.">
                {doc.source}
              </span>
            )}
            {flagged && (
              <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800"
                title={doc.review_reason || undefined}>
                Check
              </span>
            )}
          </div>
          {tab === "excluded" ? (
            <div className="truncate text-xs text-rose-700">{doc.exclude_reason || "Left out"}</div>
          ) : (
            doc.file_name && <div className="truncate font-mono text-[11px] text-slate-400">{doc.file_name}</div>
          )}
        </td>
        <td className={`${cell} whitespace-nowrap text-right`}>
          <div className="flex items-center justify-end gap-1.5">
            <button onClick={() => setOpen((v) => !v)}
              className="rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-700">
              {open ? "Hide" : "Details"}
            </button>
            <Button size="sm" variant="outline-secondary" onClick={() => onView(doc)}>
              <Lucide icon="FileText" className="mr-1 h-3.5 w-3.5" /> PDF
            </Button>
            {canEdit && tab === "review" && (
              <>
                <Button size="sm" variant="primary" disabled={busy || !doc.document_type}
                  title={!doc.document_type ? "Choose a type first" : "Keep this document"}
                  onClick={() => onAction(doc, { status: "approved" })}>
                  Approve
                </Button>
                <Button size="sm" variant="outline-danger" disabled={busy} title="Not needed for this contest"
                  onClick={() => onAction(doc, { status: "removed" })}>
                  Remove
                </Button>
              </>
            )}
            {canEdit && tab === "approved" && (
              <Button size="sm" variant="outline-secondary" disabled={busy} title="Move back to To review"
                onClick={() => onAction(doc, { status: "proposed" })}>
                Undo
              </Button>
            )}
            {canEdit && (tab === "excluded" || tab === "removed") && (
              <Button size="sm" variant="outline-primary" disabled={busy}
                onClick={() => onAction(doc, { status: "proposed" })}>
                {tab === "excluded" ? "Keep it" : "Restore"}
              </Button>
            )}
          </div>
        </td>
      </tr>
      {open && (
        <tr className="bg-slate-50/80">
          <td />
          <td colSpan={4} className="px-3 pb-3 pt-1 text-xs text-slate-600">
            <dl className="grid grid-cols-[130px_1fr] gap-x-3 gap-y-1">
              {flagged && doc.review_reason && (
                <>
                  <dt className="font-medium text-amber-800">What to check</dt>
                  <dd className="text-amber-800">{doc.review_reason}</dd>
                </>
              )}
              {doc.ai_reason && (
                <>
                  <dt className="font-medium text-slate-500">{tab === "excluded" ? "Why left out" : "Why it was picked"}</dt>
                  <dd>{doc.ai_reason}</dd>
                </>
              )}
              {notSec ? (
                <>
                  <dt className="font-medium text-slate-500">Source</dt>
                  <dd>
                    {doc.source}{doc.filers ? ` · ${doc.source === "Website" ? "from" : "issued by"} ${doc.filers}` : ""} ·{" "}
                    <a href={doc.document_url} target="_blank" rel="noreferrer" className="underline hover:text-slate-800">open the original</a>
                  </dd>
                </>
              ) : (
                <>
                  <dt className="font-medium text-slate-500">SEC filing</dt>
                  <dd>
                    {doc.form_type} · {doc.accession}{doc.filers ? ` · filed by ${doc.filers}` : ""} ·{" "}
                    <a href={doc.document_url} target="_blank" rel="noreferrer" className="underline hover:text-slate-800">open on SEC</a>
                  </dd>
                </>
              )}
              {!!doc.slides_read && (
                <>
                  <dt className="font-medium text-slate-500">Slides read</dt>
                  <dd>{doc.slides_read} image(s) transcribed; the type and key points use them</dd>
                </>
              )}
              <dt className="font-medium text-slate-500">PDF</dt>
              <dd>{doc.pdf_key ? "Stored" : doc.pdf_note || "Made when first opened"}</dd>
              {doc.reviewed_by && (
                <>
                  <dt className="font-medium text-slate-500">Reviewed</dt>
                  <dd>{doc.reviewed_by}{doc.reviewed_at ? `, ${fmtDateTime(doc.reviewed_at)}` : ""}</dd>
                </>
              )}
              {!!doc.key_points?.length && (
                <>
                  <dt className="font-medium text-slate-500">Key points</dt>
                  <dd>
                    <ul className="list-disc space-y-0.5 pl-4">
                      {doc.key_points.map((p, i) => <li key={i}>{p}</li>)}
                    </ul>
                  </dd>
                </>
              )}
              {doc.type_set_by_analyst && (
                <>
                  <dt className="font-medium text-slate-500">Type</dt>
                  <dd>Set by an analyst</dd>
                </>
              )}
            </dl>
          </td>
        </tr>
      )}
    </>
  );
};

// ─── Other activists at the company ─────────────────────────────────────────────────────

const OtherActivists = ({
  others,
  canEdit,
  onTrack,
  onOpen,
}: {
  others: OtherActivist[];
  canEdit: boolean;
  onTrack: (o: OtherActivist) => void;
  onOpen: (contestId: string) => void;
}) => (
  <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5">
    <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">
      Other activists filing at this company
    </div>
    <div className="space-y-1.5">
      {others.map((o) => (
        <div key={o.cik || o.name} className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <div className="min-w-0">
            <span className="font-medium" style={{ color: THEME_MAROON }}>{o.name}</span>
            <span className="ml-2 text-xs text-slate-500">
              {o.filings} DFAN14A{o.filings === 1 ? "" : "s"}, {fmtDate(o.first_date)} – {fmtDate(o.last_date)}
              {o.joint_with?.length ? ` · with ${o.joint_with.join(", ")}` : ""}
            </span>
          </div>
          {o.contest_id ? (
            <button onClick={() => onOpen(o.contest_id!)} className="text-xs font-medium text-emerald-700 hover:underline">
              Tracked ({o.contest_status}) – open
            </button>
          ) : canEdit ? (
            <Button size="sm" variant="outline-primary" onClick={() => onTrack(o)}
              title="Same company, same meeting: its documents are collected into this contest">Add to this contest</Button>
          ) : (
            <span className="text-xs text-slate-400">Not tracked</span>
          )}
        </div>
      ))}
    </div>
  </div>
);

// ─── Summary ────────────────────────────────────────────────────────────────────────────

const SummaryView = ({
  info,
  docs,
  canEdit,
  approvedCount,
  onBuild,
  onOpenDoc,
}: {
  info?: { building: boolean; summary: ContestSummary | null; out_of_date: boolean };
  docs: ContestDocument[];
  canEdit: boolean;
  approvedCount: number;
  onBuild: () => void;
  onOpenDoc: (id: number) => void;
}) => {
  const byId = useMemo(() => new Map(docs.map((d) => [d.id, d])), [docs]);
  const s = info?.summary;
  const b = s?.briefing;
  const advisors = s?.advisors || [];
  const building = !!info?.building;

  const Sources = ({ ids }: { ids: number[] }) => (
    <span className="ml-1 inline-flex flex-wrap gap-1 align-middle">
      {ids.filter((id) => byId.has(id)).map((id) => {
        const d = byId.get(id)!;
        return (
          <button key={id} onClick={() => onOpenDoc(id)}
            title={`${d.side} · ${d.document_type || "document"} · ${fmtDate(d.document_date)}\n${d.title || d.file_name || ""}`}
            className="rounded border border-slate-200 bg-white px-1 text-[10px] text-slate-500 hover:border-slate-400 hover:text-slate-700">
            {fmtDate(d.document_date)}
          </button>
        );
      })}
    </span>
  );
  const Points = ({ title, points, tone }: { title: string; points: SourcedPoint[]; tone?: "a" | "c" }) =>
    points.length ? (
      <div>
        <h4 className="mb-1.5 text-sm font-semibold"
          style={{ color: tone === "a" ? THEME_MAROON : tone === "c" ? COMPANY_BLUE : "#334155" }}>
          {title}
        </h4>
        <ul className="space-y-1 text-sm text-slate-700">
          {points.map((p, i) => (
            <li key={i} className="flex gap-2">
              <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-slate-400" />
              <span>{p.text}<Sources ids={p.sources} /></span>
            </li>
          ))}
        </ul>
      </div>
    ) : null;

  return (
    <div className="space-y-5 px-4 pb-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
        <span>
          {building
            ? "Building the summary… this takes a minute or two."
            : s && !s.error
              ? `Built ${fmtDateTime(s.generated_at)} from ${s.based_on?.length || 0} approved document(s)${s.ai_cost_usd != null ? ` · AI cost $${s.ai_cost_usd.toFixed(4)}` : ""}.`
              : "Built from the approved documents only, so it reflects what an analyst has checked."}
          {info?.out_of_date && !building && (
            <span className="ml-1 font-medium text-amber-700">Approved documents have changed since; rebuild to include them.</span>
          )}
        </span>
        {canEdit && (
          <Button size="sm" variant={s && !info?.out_of_date ? "outline-primary" : "primary"}
            disabled={building || approvedCount === 0} onClick={onBuild}
            title={approvedCount === 0 ? "Approve some documents first" : undefined}>
            <Lucide icon="RefreshCw" className={`mr-1.5 h-3.5 w-3.5 ${building ? "animate-spin" : ""}`} />
            {s ? "Rebuild summary" : "Build summary"}
          </Button>
        )}
      </div>

      {s?.error && <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{s.error}</div>}
      {!s && !building && (
        <div className="py-6 text-center text-sm text-slate-400">
          {approvedCount === 0 ? "Approve the documents to keep, then build the summary." : "No summary yet."}
        </div>
      )}

      {b && (
        <>
          <p className="text-[15px] leading-relaxed text-slate-800">{b.overview}</p>
          {b.latest && (
            <div className="rounded-md border-l-4 border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <span className="font-medium">Latest: </span>{b.latest}
            </div>
          )}
          {advisors.length > 0 && (
            <div className="rounded-md border border-slate-300 bg-white shadow-sm">
              <h4 className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold text-slate-800">
                Proxy advisor recommendations
              </h4>
              <div className="divide-y divide-slate-100">
                {advisors.map((a, i) => (
                  <div key={i} className="px-3 py-2.5 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <b className="text-[15px] text-slate-900">{a.advisor}</b>
                      <span className={`rounded border px-2 py-0.5 text-xs font-bold uppercase tracking-wide ${ADVISOR_STYLE[a.side]}`}>
                        {a.side}
                      </span>
                      {a.card && <b className="text-xs text-slate-700">{a.card.toUpperCase()} card</b>}
                      <span className="text-xs text-slate-500">
                        {[a.date ? fmtDate(a.date) : null, a.reported_by.length ? `reported by ${a.reported_by.join(" and ")}` : null]
                          .filter(Boolean).join(" · ")}
                      </span>
                      <Sources ids={a.sources} />
                    </div>
                    {a.summary && <p className="mt-1 text-slate-700">{a.summary}</p>}
                    <div className="mt-1 space-y-0.5 text-xs text-slate-600">
                      {([
                        ["FOR", "activist nominees", a.for_activist_nominees],
                        // only telling when it backs some of them (a Split); on a Management call it is every one
                        ["NOT backed", "activist nominees", a.for_activist_nominees.length ? a.activist_nominees_not_backed || [] : []],
                        ["FOR", "company nominees", a.for_company_nominees],
                        ["WITHHOLD", "from company nominees", a.withhold_from_company_nominees],
                        ["WITHHOLD", "from activist nominees", a.withhold_from_activist_nominees],
                      ] as Array<[string, string, string[]]>).filter(([, , names]) => names.length > 0).map(([verb, whom, names]) => (
                        <div key={verb + whom}>
                          <b className={verb === "FOR" ? "text-emerald-700" : verb === "WITHHOLD" ? "text-rose-700" : "text-slate-500"}>{verb}</b> {whom}:{" "}
                          <span className="text-slate-800">{names.map((n) => (n.toLowerCase() === "all" ? "all" : n)).join(", ")}</span>
                        </div>
                      ))}
                    </div>
                    {a.ambiguous && (
                      <div className="mt-1.5 flex items-start gap-1.5 rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">
                        <Lucide icon="AlertTriangle" className="mt-px h-3.5 w-3.5 shrink-0" />
                        <span><b>Check:</b> {a.ambiguity || "an analyst should confirm this reading"}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <div className="border-t border-slate-100 px-3 py-1.5 text-[11px] text-slate-400">
                A WITHHOLD on a company nominee is not counted as support for the activist.
              </div>
            </div>
          )}
          <div className="grid gap-5 md:grid-cols-2">
            <div className="space-y-4">
              <Points title="Activist's case" points={b.activist_case} tone="a" />
              <Points title="What the activist wants" points={b.activist_asks} tone="a" />
            </div>
            <div className="space-y-4">
              <Points title="Company's response" points={b.company_case} tone="c" />
            </div>
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            <Points title="Nominees" points={b.nominees} />
            {advisors.length === 0 && b.proxy_advisors.length > 0 && (
              <div>
                <h4 className="mb-1.5 text-sm font-semibold text-slate-700">Proxy advisors</h4>
                <ul className="space-y-1 text-sm text-slate-700">
                  {b.proxy_advisors.map((a, i) => (
                    <li key={i}><b>{a.advisor}:</b> {a.recommendation}<Sources ids={a.sources} /></li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          {b.key_dates.length > 0 && (
            <div>
              <h4 className="mb-1.5 text-sm font-semibold text-slate-700">Key dates</h4>
              <div className="space-y-1">
                {/* in date order (the model does not always give them so); undated ones last */}
                {[...b.key_dates].sort((x, y) => (x.date || "9999").localeCompare(y.date || "9999")).map((k, i) => (
                  <div key={i} className="flex gap-3 text-sm">
                    <span className="w-28 shrink-0 tabular-nums text-slate-500">{k.date ? fmtDate(k.date) : "—"}</span>
                    <span className="text-slate-700">{k.event}<Sources ids={k.sources} /></span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {!!s?.tables?.length && (
        <div className="space-y-4">
          <h4 className="text-sm font-semibold text-slate-700">
            Tables from the documents <span className="font-normal text-slate-400">(copied exactly as filed)</span>
          </h4>
          {s.tables.map((t, i) => (
            <div key={i} className="overflow-hidden rounded-md border border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-3 py-2">
                <span className="text-sm font-medium text-slate-700">{t.caption}</span>
                <button onClick={() => onOpenDoc(t.doc_id)} className="text-xs text-slate-500 underline hover:text-slate-700">
                  {t.side} · {fmtDate(t.document_date)} · {t.file_name || `#${t.doc_id}`}
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <tbody>
                    {t.rows.map((r, ri) => (
                      <tr key={ri} className={ri === 0 ? "bg-slate-50 font-semibold text-slate-700" : "border-t border-slate-100 text-slate-700"}>
                        {r.map((cell, ci) => (
                          <td key={ci} className={`px-2.5 py-1.5 ${ci > 0 ? "text-right tabular-nums" : ""}`}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {t.truncated && <div className="px-3 py-1 text-[11px] text-slate-400">Shortened; open the document for the full table.</div>}
            </div>
          ))}
        </div>
      )}
      {s && !s.error && !s.tables?.length && !building && (
        <div className="text-xs text-slate-400">
          No data tables found in the approved documents{s.tables_found ? " worth showing" : ""} (decks filed as images have no readable tables).
        </div>
      )}
    </div>
  );
};

// ─── Contest detail ─────────────────────────────────────────────────────────────────────

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div>
    <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{label}</div>
    <div className="text-sm text-slate-700">{children}</div>
  </div>
);

const ContestPanel = ({
  contestId,
  canEdit,
  onChanged,
  onOpenContest,
}: {
  contestId: string;
  canEdit: boolean;
  onChanged: () => void;
  onOpenContest: (id: string) => void;
}) => {
  const { user } = useAppSelector((s: RootState) => s.authentiction);
  const [detail, setDetail] = useState<ContestDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [acting, setActing] = useState(false);
  const [agm, setAgm] = useState("");
  const [start, setStart] = useState("");
  const [tab, setTab] = useState<DocTab | "summary">("review");
  // "all", "Company", "Activist", or one activist's name when the contest has several
  const [side, setSide] = useState<string>("all");
  const [waitingSince, setWaitingSince] = useState<number | null>(null);
  const [summaryPolling, setSummaryPolling] = useState(false);
  const lastCollected = useRef<string | null | undefined>(undefined);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const d = await api.getContest(contestId);
      setDetail(d);
      setAgm(d.contest.agm_date || "");
      setStart(d.contest.start_date || "");
      if (lastCollected.current !== undefined && d.contest.last_collected_at !== lastCollected.current) {
        setWaitingSince(null);   // the collection reported back
        onChanged();
      }
      lastCollected.current = d.contest.last_collected_at;
    } catch {
      setDetail(null);
    } finally {
      setLoading(false);
    }
  }, [contestId, onChanged]);

  useEffect(() => {
    lastCollected.current = undefined;
    setWaitingSince(null);
    setTab("review");
    setSide("all");
    setSummaryPolling(false);
    load();
  }, [contestId]); // eslint-disable-line react-hooks/exhaustive-deps

  // While a collection runs, re-read every POLL_MS until it reports back.
  useEffect(() => {
    // also when the page is opened on a contest that is already being collected (New contest)
    if (!waitingSince && !detail?.collecting) return;
    const t = setInterval(() => {
      if (waitingSince && Date.now() - waitingSince > POLL_LIMIT_MS) {
        setWaitingSince(null);
        return;
      }
      load(true);
    }, POLL_MS);
    return () => clearInterval(t);
  }, [waitingSince, !!detail?.collecting, load]); // eslint-disable-line react-hooks/exhaustive-deps

  // While the summary is building, re-read every 8 s until it is done.
  useEffect(() => {
    const building = !!detail?.summary?.building;
    if (!building && !summaryPolling) return;
    const t = setInterval(() => load(true), 8000);
    return () => clearInterval(t);
  }, [detail?.summary?.building, summaryPolling, load]);
  useEffect(() => {
    if (summaryPolling && detail && !detail.summary?.building) {
      const s = detail.summary?.summary;
      if (s && Date.now() - new Date(s.generated_at).getTime() < 5 * 60 * 1000) setSummaryPolling(false);
    }
  }, [detail, summaryPolling]);

  const buildSummary = async () => {
    try {
      await api.buildSummary(contestId);
      setSummaryPolling(true);
      toast.info("Building the summary from the approved documents…");
      await load(true);
    } catch {
      /* toasted */
    }
  };

  const trackOther = async (o: OtherActivist) => {
    setActing(true);
    try {
      await api.trackOther(contestId, { name: o.name, cik: o.cik, created_by: getCreatorEmail(user) });
      toast.success(`${o.name} added to this contest. Its documents are being collected.`);
      setWaitingSince(Date.now());
      await load(true);
      onChanged();
    } catch {
      /* toasted */
    } finally {
      setActing(false);
    }
  };

  const editContest = async (body: Parameters<typeof api.editContest>[1], done?: string) => {
    setActing(true);
    try {
      const r = await api.editContest(contestId, body);
      if (r.collecting) setWaitingSince(Date.now());
      if (done) toast.success(done);
      await load(true);
      onChanged();
    } catch {
      /* toasted by the interceptor */
    } finally {
      setActing(false);
    }
  };

  const collect = async () => {
    setActing(true);
    try {
      await api.collectNow(contestId, getCreatorEmail(user));
      setWaitingSince(Date.now());
      toast.info("Checking SEC for new documents. They appear here as they are read; you get an email when it finishes.");
    } catch {
      /* 409 "already running" is toasted by the interceptor */
    } finally {
      setActing(false);
    }
  };

  // The contest list (counts) is refreshed once the analyst pauses, not after every click.
  const listTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const changedSoon = () => {
    if (listTimer.current) clearTimeout(listTimer.current);
    listTimer.current = setTimeout(onChanged, 2500);
  };
  useEffect(() => () => {
    if (listTimer.current) clearTimeout(listTimer.current);
  }, []);
  // Only the newest reply is applied, so two quick changes cannot land out of order.
  const editSeq = useRef(0);

  // What the analyst chose, shown at once; the server's reply then replaces it.
  const applyLocally = (doc: ContestDocument, body: Parameters<typeof api.editDocument>[2]) => {
    setDetail((prev) => {
      if (!prev) return prev;
      const all = [...prev.documents, ...prev.excluded, ...prev.removed].map((d) => {
        if (d.id !== doc.id) return d;
        const next = { ...d };
        if (body.document_type) {
          next.document_type = body.document_type === "Presentation"
            ? (d.document_type === "Main Deck" ? "Main Deck" : "Supplemental Deck")
            : body.document_type;
          next.type_set_by_analyst = body.document_type !== "Presentation";
        }
        if (body.status) next.status = body.status;
        return next;
      });
      return {
        ...prev,
        documents: all.filter((d) => d.status === "proposed" || d.status === "approved"),
        excluded: all.filter((d) => d.status === "excluded"),
        removed: all.filter((d) => d.status === "removed"),
      };
    });
  };

  const onAction: DocAction = async (doc, body) => {
    const seq = ++editSeq.current;
    // A type change shows at once and never blocks the row; a status change (approve may
    // have to make the PDF) shows the row as busy until the server answers.
    if (body.status) setBusyId(doc.id);
    applyLocally(doc, body);
    try {
      const r = await api.editDocument(contestId, doc.id, { ...body, reviewed_by: getCreatorEmail(user) });
      if (seq === editSeq.current && r?.contest) setDetail(r);
      if (body.status === "approved") toast.success(`Approved: ${doc.title || doc.file_name || "document"}`);
      if (body.status === "removed") toast.info("Removed. It is under the Removed tab if you need it back.");
      changedSoon();
    } catch {
      if (seq === editSeq.current) load(true);   // put back what the server has
    } finally {
      if (body.status) setBusyId(null);
    }
  };

  const onView = (doc: ContestDocument) => {
    const win = window.open(api.documentPdfUrl(contestId, doc.id), "_blank");
    if (win) win.opener = null;
    else toast.info("Pop-ups are blocked for this site; allow them, or use Details → open on SEC.");
    // A left-out document's PDF is made on first open, so its Details may now say "Stored".
    setTimeout(() => load(true), 4000);
  };

  const lists = useMemo(() => {
    const docs = detail?.documents || [];
    return {
      review: docs.filter((d) => d.status === "proposed"),
      approved: docs.filter((d) => d.status === "approved"),
      excluded: detail?.excluded || [],
      removed: detail?.removed || [],
    } as Record<DocTab, ContestDocument[]>;
  }, [detail]);

  if (loading && !detail) return <div className="p-8 text-center text-slate-500">Loading…</div>;
  if (!detail) return <div className="p-8 text-center text-slate-500">This contest could not be loaded.</div>;

  const c = detail.contest;
  const activists = activistsOf(c);
  const rows = (tab === "summary" ? [] : lists[tab])
    .filter((d) => side === "all" || d.side === side || (d.side === "Activist" && d.activist === side))
    .sort((a, b) =>
      // flagged first in To review, then by date
      (tab === "review" ? Number(!!b.needs_review) - Number(!!a.needs_review) : 0) ||
      (a.document_date || "").localeCompare(b.document_date || "")
    );
  const flaggedCount = lists.review.filter((d) => d.needs_review).length;
  const tabInfo = DOC_TABS.find((t) => t.key === tab);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="rounded-lg border border-slate-200 bg-white p-5">
        {/* never wraps: the buttons stay in the top-right corner whatever the title's length or the buttons shown */}
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold text-slate-800">
                {c.company_name}
                {c.ticker && <span className="ml-1.5 font-normal text-slate-400">{c.ticker}</span>}
              </h2>
              <StatusPill status={c.status} />
            </div>
            <div className="mt-0.5 text-sm text-slate-500">
              {activists.length > 1 ? "Activists: " : "Activist: "}
              {activists.map((a, i) => (
                <span key={a.name}>
                  {i > 0 && <span className="text-slate-300"> · </span>}
                  <span className="font-medium" style={{ color: THEME_MAROON }}>{a.name}</span>
                  {a.website && (
                    <a className="ml-1.5 text-xs underline" href={a.website} target="_blank" rel="noreferrer">website</a>
                  )}
                </span>
              ))}
              {activists.length > 1 && (
                <span className="ml-2 text-xs text-slate-400">independent campaigns at the same meeting</span>
              )}
            </div>
          </div>
          {canEdit && (
            <div className="ml-auto flex shrink-0 flex-wrap justify-end gap-2">
              {c.status === "proposed" && (
                <>
                  <Button variant="primary" disabled={acting}
                    onClick={() => editContest({ status: "monitoring" }, "Approved. Collecting its documents from SEC now.")}>
                    Approve contest
                  </Button>
                  <Button variant="outline-danger" disabled={acting} onClick={() => editContest({ status: "rejected" }, "Marked as not a contest.")}>
                    Not a contest
                  </Button>
                </>
              )}
              {c.status === "monitoring" && (
                <>
                  <Button variant="outline-primary" disabled={acting || !!waitingSince || !!detail.collecting} onClick={collect}>
                    <Lucide icon="RefreshCw" className={`mr-1.5 h-4 w-4 ${waitingSince || detail.collecting ? "animate-spin" : ""}`} />
                    {waitingSince || detail.collecting ? "Checking SEC…" : "Check SEC now"}
                  </Button>
                  <Button variant="outline-secondary" disabled={acting}
                    onClick={() => editContest({ status: "closed" }, "Closed. SEC is no longer checked for this contest.")}>
                    Close
                  </Button>
                </>
              )}
              {c.status === "closed" && (
                <Button variant="outline-primary" disabled={acting} onClick={() => editContest({ status: "monitoring" }, "Reopened.")}>
                  Reopen
                </Button>
              )}
              {c.status === "rejected" && (
                <Button variant="outline-secondary" disabled={acting} onClick={() => editContest({ status: "proposed" })}>
                  Back to proposed
                </Button>
              )}
            </div>
          )}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 md:grid-cols-4">
          <Fact label="Proxy season">{c.season_year}</Fact>
          <Fact label="Collect documents from">
            <div className="flex items-center gap-1.5">
              <input type="date" value={start} disabled={!canEdit || acting} onChange={(e) => setStart(e.target.value)}
                title="Documents are collected from 30 days before this date. Move it earlier to fetch older ones from SEC."
                className="w-36 rounded border border-slate-300 px-1.5 py-0.5 text-sm" />
              {canEdit && start && start !== c.start_date && (
                <Button size="sm" variant="primary" disabled={acting}
                  onClick={() => editContest({ start_date: start, requested_by: getCreatorEmail(user) },
                    start < c.start_date ? "Saved. Fetching the older documents from SEC now." : "Saved.")}>
                  Save
                </Button>
              )}
            </div>
            <div className="text-[11px] text-slate-400">and 30 days before</div>
          </Fact>
          <Fact label="Annual meeting">
            <div className="flex items-center gap-1.5">
              <input type="date" value={agm} disabled={!canEdit || acting} onChange={(e) => setAgm(e.target.value)}
                className="w-36 rounded border border-slate-300 px-1.5 py-0.5 text-sm" />
              {canEdit && agm !== (c.agm_date || "") && (
                <Button size="sm" variant="primary" disabled={acting}
                  onClick={() => editContest(agm ? { agm_date: agm } : { clear_agm_date: true }, "Meeting date saved.")}>
                  Save
                </Button>
              )}
            </div>
          </Fact>
          <Fact label="SEC last checked">
            {detail.collecting ? (
              <span className="text-amber-700">
                {detail.collecting.stage === "reading" && detail.collecting.total
                  ? `collecting… ${detail.collecting.done} of ${detail.collecting.total} documents`
                  : `${detail.collecting.stage}…`}
              </span>
            ) : waitingSince ? <span className="text-amber-700">checking now…</span> : fmtDateTime(c.last_collected_at)}
            {c.ai_cost && (
              <div className="text-[11px] text-slate-400"
                title={`Measured OpenAI cost: collecting $${(c.ai_cost.collect_usd || 0).toFixed(4)}, summaries $${(c.ai_cost.summary_usd || 0).toFixed(4)}`}>
                AI cost so far ${c.ai_cost.total_usd.toFixed(4)} ({c.ai_cost.calls} calls)
              </div>
            )}
          </Fact>
        </div>

        <div className="mt-3 border-t border-slate-100 pt-3">
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Contest websites</div>
          <div className="mt-1 space-y-1 text-sm">
            {[
              ...activists.map((a) => ({
                key: a.name, site: a.website || "", foundIn: a.website_found_in,
                label: activists.length > 1 ? shortName(a.name) : "Activist",
                body: { activist_website: "", activist_website_for: a.name },
              })),
              {
                key: "company", site: c.company_website || "", foundIn: c.company_website_found_in,
                label: "Company", body: { company_website: "" },
              },
            ].map(({ key, site, foundIn, label, body }) => (
              <div key={key} className="flex min-w-0 items-center gap-2">
                <span className="w-28 shrink-0 text-xs text-slate-500">{label}</span>
                {site ? (
                  <>
                    <a href={site} target="_blank" rel="noreferrer" className="min-w-0 truncate text-sm underline" title={site}
                      style={{ color: THEME_MAROON }}>{site}</a>
                    {foundIn != null && <span className="shrink-0 text-xs text-slate-400">found in #{foundIn}</span>}
                    {canEdit && (
                      <button disabled={acting} title="Wrong website: stop reading it and do not find it again"
                        className="shrink-0 text-slate-400 hover:text-red-600"
                        onClick={() => editContest({ ...body, requested_by: getCreatorEmail(user) }, "Website removed. It will not be found again.")}>
                        <Lucide icon="X" className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </>
                ) : (
                  <span className="text-xs text-slate-400">none found in its filings yet</span>
                )}
              </div>
            ))}
          </div>
          <div className="mt-2 text-[11px] text-slate-400">
            Found automatically: the campaign or "vote" website each side prints in its own SEC filings. Each check reads
            these websites (the page and the pages and PDFs it links to) and PR Newswire / GlobeNewswire releases. A copy
            of an SEC filing is left out as its duplicate. Business Wire cannot be read: it does not allow automated access.
          </div>
        </div>

        {c.status === "proposed" && c.detection_reason && (
          <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <span className="font-medium">Why the system thinks this is a contest: </span>
            {c.detection_reason}
          </div>
        )}
        {!!detail.other_activists?.length && (
          <OtherActivists others={detail.other_activists} canEdit={canEdit} onTrack={trackOther} onOpen={onOpenContest} />
        )}
        {c.last_collect_note && !waitingSince && (
          <div className="mt-3 text-xs text-slate-500">Last check: {c.last_collect_note}</div>
        )}
      </div>

      {/* Documents */}
      <div className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-4 pt-3">
          <div className="flex flex-wrap gap-1">
            <button onClick={() => setTab("summary")}
              className={`-mb-px border-b-2 px-3 pb-2.5 text-sm font-medium ${tab === "summary" ? "text-slate-900" : "border-transparent text-slate-500 hover:text-slate-700"}`}
              style={tab === "summary" ? { borderColor: THEME_MAROON } : undefined}>
              Summary
              {detail.summary?.out_of_date && <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-amber-500 align-middle" />}
            </button>
            {DOC_TABS.map((t) => (
              <button key={t.key} onClick={() => setTab(t.key)}
                className={`-mb-px border-b-2 px-3 pb-2.5 text-sm font-medium ${tab === t.key ? "text-slate-900" : "border-transparent text-slate-500 hover:text-slate-700"}`}
                style={tab === t.key ? { borderColor: THEME_MAROON } : undefined}>
                {t.label}
                <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[11px] ${tab === t.key ? "bg-slate-800 text-white" : "bg-slate-100 text-slate-500"}`}>
                  {lists[t.key].length}
                </span>
              </button>
            ))}
          </div>
        </div>
        {tab !== "summary" && (
          <div className="flex flex-wrap items-center gap-1 px-4 pt-3 text-xs">
            {["all", ...(activists.length > 1 ? activists.map((a) => a.name) : ["Activist"]), "Company"].map((s) => (
              <button key={s} onClick={() => setSide(s)} title={activists.length > 1 && s !== "all" && s !== "Company" ? s : undefined}
                className={`rounded-full px-2.5 py-1 ${side === s ? "bg-slate-800 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
                {s === "all" ? (activists.length > 1 ? "All" : "Both sides") : activists.length > 1 && s !== "Company" ? shortName(s) : s}
              </button>
            ))}
          </div>
        )}

        {tab === "summary" ? (
          <div className="pt-3">
            <SummaryView info={detail.summary} docs={detail.documents} canEdit={canEdit}
              approvedCount={lists.approved.length} onBuild={buildSummary}
              onOpenDoc={(id) => {
                const d = detail.documents.find((x) => x.id === id);
                if (d) onView(d);
              }} />
          </div>
        ) : (<>
        <div className="px-4 py-2.5 text-xs text-slate-500">
          {tabInfo?.help}
          {tab === "review" && flaggedCount > 0 && (
            <span className="ml-1 font-medium text-amber-700">
              {flaggedCount} marked “Check” need a closer look (shown first; see Details).
            </span>
          )}
        </div>

        {rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full table-fixed">
              <colgroup>
                <col className="w-28" />
                <col className="w-24" />
                <col className="w-48" />
                <col />
                <col className="w-[300px]" />
              </colgroup>
              <thead className="bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-medium">Date</th>
                  <th className="px-3 py-2 font-medium">Side</th>
                  <th className="px-3 py-2 font-medium">Type</th>
                  <th className="px-3 py-2 font-medium">Document</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => (
                  <DocumentRow key={d.id} doc={d} tab={tab} canEdit={canEdit} busy={busyId === d.id}
                    onAction={onAction} onView={onView} several={activists.length > 1} />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="px-4 pb-8 pt-4 text-center text-sm text-slate-400">
            {waitingSince || detail.collecting
              ? "Collecting from SEC… documents appear here as they are read. You get an email when it finishes."
              : "Nothing here."}
          </div>
        )}
        </>)}
      </div>
    </div>
  );
};

// ─── Page ───────────────────────────────────────────────────────────────────────────────

function ContestTracker() {
  const { user } = useAppSelector((s: RootState) => s.authentiction);
  const userType = (user?.user_type || "").trim().toLowerCase();
  const canEdit = userType === "admin" || userType === "analyst";
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedId = searchParams.get("contest");
  const [tab, setTab] = useState<ContestStatus | "all">("monitoring");
  const [contests, setContests] = useState<Contest[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [newOpen, setNewOpen] = useState(false);

  const loadList = useCallback(async () => {
    try {
      setContests(await api.listContests());
    } catch {
      setContests([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadList();
  }, [loadList]);

  // A contest opened by link (?contest=) shows under its own status tab.
  useEffect(() => {
    if (!selectedId) return;
    const c = contests.find((x) => x.id === selectedId);
    if (c && tab !== "all" && c.status !== tab) setTab(c.status);
  }, [selectedId, contests]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => {
    const out: Record<string, number> = { all: contests.length };
    contests.forEach((c) => (out[c.status] = (out[c.status] || 0) + 1));
    return out;
  }, [contests]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contests.filter(
      (c) =>
        (tab === "all" || c.status === tab) &&
        (!q || [c.company_name, c.ticker, ...activistsOf(c).map((a) => a.name)].some((v) => (v || "").toLowerCase().includes(q)))
    );
  }, [contests, tab, search]);

  const select = (id: string) => setSearchParams({ contest: id });

  return (
    <div className="p-5">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold" style={{ color: THEME_MAROON }}>Contest Tracker</h1>
          <p className="text-sm text-slate-500">
            Proxy contests and their decks, press releases and letters, collected from SEC for review.
          </p>
        </div>
        {canEdit && (
          <Button variant="primary" onClick={() => setNewOpen(true)}>
            <Lucide icon="Plus" className="mr-1.5 h-4 w-4" /> New contest
          </Button>
        )}
      </div>

      <div className="grid grid-cols-12 gap-5">
        {/* List */}
        <div className="col-span-12 lg:col-span-4 xl:col-span-3">
          <div className="mb-3 flex flex-wrap gap-1">
            {STATUS_TABS.map((t) => (
              <button key={t.key} onClick={() => setTab(t.key)}
                className={`rounded-full px-3 py-1 text-xs font-medium ${tab === t.key ? "text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
                style={tab === t.key ? { background: THEME_MAROON } : undefined}>
                {t.label} {counts[t.key] ? `(${counts[t.key]})` : ""}
              </button>
            ))}
          </div>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search company or activist"
            className="mb-3 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          <div className="space-y-2">
            {loading && <div className="p-4 text-center text-sm text-slate-500">Loading…</div>}
            {!loading && visible.length === 0 && (
              <div className="rounded-md border border-dashed border-slate-200 p-4 text-center text-sm text-slate-400">
                No {tab === "all" ? "" : tab} contests.
              </div>
            )}
            {visible.map((c) => (
              <button key={c.id} onClick={() => select(c.id)}
                className={`block w-full rounded-lg border px-3 py-2.5 text-left transition ${selectedId === c.id ? "border-[#8b1828] bg-rose-50/40 shadow-sm" : "border-slate-200 bg-white hover:border-slate-300"}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-semibold text-slate-800" title={c.company_name}>
                    {c.ticker ? `${c.ticker} · ` : ""}<span className="font-normal text-slate-500">{c.company_name}</span>
                  </span>
                  <StatusPill status={c.status} />
                </div>
                <div className="mt-0.5 truncate text-sm" style={{ color: THEME_MAROON }}
                  title={activistsOf(c).map((a) => a.name).join("\n")}>
                  {activistsOf(c).length > 1
                    ? `${activistsOf(c).map((a) => shortName(a.name)).join(" · ")} (${activistsOf(c).length} activists)`
                    : c.activist_name}
                </div>
                <div className="mt-1.5 flex gap-3 text-xs text-slate-500">
                  <span><b className="text-slate-700">{c.proposed_count || 0}</b> to review</span>
                  <span><b className="text-emerald-700">{c.approved_count || 0}</b> approved</span>
                  <span className="ml-auto">{c.season_year}</span>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Detail */}
        <div className="col-span-12 lg:col-span-8 xl:col-span-9">
          {selectedId ? (
            <ContestPanel contestId={selectedId} canEdit={canEdit} onChanged={loadList} onOpenContest={select} />
          ) : (
            <div className="rounded-lg border border-dashed border-slate-200 p-10 text-center text-slate-400">
              Pick a contest on the left{canEdit ? ", or create one" : ""}.
            </div>
          )}
        </div>
      </div>

      {newOpen && (
        <NewContestModal
          onClose={() => setNewOpen(false)}
          onCreated={(c) => {
            setNewOpen(false);
            setTab("monitoring");
            loadList();
            select(c.id);
          }}
        />
      )}
    </div>
  );
}

export default ContestTracker;
