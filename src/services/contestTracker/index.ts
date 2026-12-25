import axios from "axios";
import { axiosInstance } from "../index";
import { activistCampaignsApiBaseURL } from "@/config/environment";

// Contest Tracker -- the FastAPI service's /api/contest-tracker routes (stored in S3 by the
// backend; Django is not involved). Calls go through axiosInstance, whose interceptor toasts
// failures, except the two that must stay silent: the PDF (a blob error body cannot be read by
// that handler) and the "Possible contest" flags (a background badge).

export type ContestStatus = "proposed" | "monitoring" | "closed" | "rejected";
export type DocumentStatus = "proposed" | "approved" | "removed" | "excluded";
export type DocumentType =
  | "Main Deck"
  | "Supplemental Deck"
  | "Press Release"
  | "Shareholder Letter"
  | "Proxy Advisor PR";

export const DOCUMENT_TYPES: DocumentType[] = [
  "Main Deck",
  "Supplemental Deck",
  "Press Release",
  "Shareholder Letter",
  "Proxy Advisor PR",
];

// website_found_in: the document # whose text printed the website (found automatically)
export type ContestActivist = { name: string; ciks: string[]; website?: string | null; website_found_in?: number | null };

export type Contest = {
  id: string;
  company_name: string;
  company_cik: string;
  ticker?: string | null;
  activist_name: string;
  activist_ciks: string[];
  activist_website?: string | null;
  // every activist at this company's meeting (one contest per company + meeting); the first is the
  // lead, mirrored in activist_name / activist_ciks / activist_website
  activists?: ContestActivist[];
  // the company's contest page (e.g. its "vote WHITE" site or IR materials page); read like the activist's
  company_website?: string | null;
  company_website_found_in?: number | null;
  ignored_sites?: string[];   // websites an analyst removed; never found again
  season_year: number;
  agm_date?: string | null;
  // where the meeting date came from: the proxy statement on SEC (filled in automatically), or an
  // analyst (then never changed from SEC)
  agm_date_source?: {
    by: "sec" | "analyst";
    form?: string; filed?: string; accession?: string; url?: string; side?: string | null;
  } | null;
  status: ContestStatus;
  origin: "detected" | "manual" | "from_filings";
  start_date: string;
  detected_accession?: string | null;
  detection_reason?: string | null;
  notes?: string | null;
  last_collected_at?: string | null;
  last_collect_note?: string | null;
  // measured OpenAI cost of this contest so far (collections + summaries)
  ai_cost?: { total_usd: number; calls: number; collect_usd?: number; summary_usd?: number } | null;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
  approved_count?: number;
  proposed_count?: number;
  review_count?: number;
  excluded_count?: number;
};

export type ContestDocument = {
  id: number;
  contest_id: string;
  side: "Activist" | "Company";
  activist?: string | null;   // which activist, on the activist side
  document_type?: DocumentType | null;
  type_set_by_analyst?: boolean;
  title?: string | null;
  document_date?: string | null;
  file_name?: string | null;
  // "sec", or where a non-SEC document came from: "PR Newswire" | "GlobeNewswire" | "Website"
  source?: string | null;
  form_type?: string | null;
  accession?: string | null;
  document_url: string;
  filers?: string | null;
  status: DocumentStatus;
  needs_review?: boolean;
  review_reason?: string | null;
  exclude_reason?: string | null;
  ai_reason?: string | null;
  duplicate_of?: number | null;
  pdf_key?: string | null;
  pdf_note?: string | null;
  key_points?: string[];
  slides_read?: number;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
};

export type OtherActivist = {
  name: string;
  cik?: string | null;
  filings: number;
  first_date: string;
  last_date: string;
  joint_with?: string[];
  contest_id?: string | null;
  contest_status?: ContestStatus | null;
};

export type SourcedPoint = { text: string; sources: number[] };

export type ContestBriefing = {
  overview: string;
  activist_case: SourcedPoint[];
  activist_asks: SourcedPoint[];
  company_case: SourcedPoint[];
  nominees: SourcedPoint[];
  proxy_advisors: Array<{ advisor: string; recommendation: string; sources: number[] }>;
  key_dates: Array<{ date?: string | null; event: string; sources: number[] }>;
  latest: string;
};

export type SummaryTable = {
  caption: string;
  rows: string[][];
  truncated?: boolean;
  doc_id: number;
  file_name?: string | null;
  side: "Activist" | "Company";
  document_date?: string;
};

export type AdvisorSide = "Management" | "Activist" | "Split" | "Withhold only" | "Unclear";

/** One proxy advisor's latest recommendation, read from the approved documents that report it.
 *  A WITHHOLD on a company nominee is never counted as support for the activist. */
export type AdvisorRecommendation = {
  advisor: string;
  side: AdvisorSide;
  for_activist_nominees: string[];
  activist_nominees_not_backed?: string[];
  for_company_nominees: string[];
  withhold_from_company_nominees: string[];
  withhold_from_activist_nominees: string[];
  card?: string | null;
  summary: string;
  reported_by: Array<"Activist" | "Company" | "Advisor">;
  date?: string | null;
  ambiguous: boolean;
  ambiguity?: string | null;
  sources: number[];
};

export type ContestSummary = {
  generated_at: string;
  based_on?: number[];
  briefing?: ContestBriefing;
  advisors?: AdvisorRecommendation[];
  tables?: SummaryTable[];
  tables_found?: number;
  ai_cost_usd?: number;
  error?: string;
};

export type ContestDetail = {
  contest: Contest;
  documents: ContestDocument[];
  removed: ContestDocument[];
  excluded: ContestDocument[];
  other_activists?: OtherActivist[];
  summary?: { building: boolean; summary: ContestSummary | null; out_of_date: boolean };
  // while documents are being collected; null otherwise
  collecting?: { stage: string; total: number | null; done: number; started_at: string } | null;
};

// The page's own address, for the link in the "collection finished" email.
const pageOrigin = () => (typeof window !== "undefined" ? window.location.origin : undefined);

export type ContestFlag = {
  is_contest: boolean;
  reason?: string | null;
  evidence?: string | null;
  contest_id?: string | null;
  contest_status?: ContestStatus | null;
};

const opts = { baseURL: activistCampaignsApiBaseURL };

const authHeader = (): Record<string, string> => {
  const token = localStorage.getItem("token");
  return token ? { Authorization: `JWT ${token}` } : {};
};

export const contestTrackerService = {
  async listContests(statuses?: ContestStatus[]): Promise<Contest[]> {
    const params = statuses && statuses.length ? { status: statuses.join(",") } : undefined;
    const r = await axiosInstance.get(`/api/contest-tracker/contests`, { ...opts, params });
    return r.data?.contests || [];
  },

  async getContest(id: string): Promise<ContestDetail> {
    const r = await axiosInstance.get(`/api/contest-tracker/contests/${encodeURIComponent(id)}`, opts);
    return r.data;
  },

  async createContest(body: {
    company: string;
    activist_name: string;
    activist_cik?: string;
    activist_website?: string;
    company_website?: string;
    season_year?: number;
    start_date?: string;
    agm_date?: string;
    created_by?: string;
  }): Promise<{ contest: Contest; collecting: boolean }> {
    const r = await axiosInstance.post(`/api/contest-tracker/contests`, { ...body, page_origin: pageOrigin() }, opts);
    return r.data;
  },

  async createFromFilings(filingIds: number[], createdBy?: string): Promise<Contest[]> {
    const r = await axiosInstance.post(
      `/api/contest-tracker/contests/from-filings`,
      { filing_ids: filingIds, created_by: createdBy, page_origin: pageOrigin() },
      opts
    );
    return r.data?.contests || [];
  },

  async editContest(
    id: string,
    body: Partial<{
      status: ContestStatus;
      agm_date: string;
      clear_agm_date: boolean;
      start_date: string;
      season_year: number;
      notes: string;
      activist_name: string;
      activist_website: string;   // "" clears it
      activist_website_for: string;   // which activist (its name); the lead when not given
      company_website: string;
      requested_by: string;   // emailed when a collection this edit starts finishes
    }>
  ): Promise<{ contest: Contest; collecting: boolean }> {
    const r = await axiosInstance.patch(`/api/contest-tracker/contests/${encodeURIComponent(id)}`,
      { ...body, page_origin: pageOrigin() }, opts);
    return r.data;
  },

  async buildSummary(id: string): Promise<void> {
    await axiosInstance.post(`/api/contest-tracker/contests/${encodeURIComponent(id)}/summary`, {}, opts);
  },

  async trackOther(id: string, body: { name: string; cik?: string | null; created_by?: string }): Promise<Contest> {
    const r = await axiosInstance.post(
      `/api/contest-tracker/contests/${encodeURIComponent(id)}/track-other`,
      { ...body, cik: body.cik || undefined, page_origin: pageOrigin() },
      opts
    );
    return r.data?.contest;
  },

  /** requestedBy is emailed when the collection finishes (only when it found new documents). */
  async collectNow(id: string, requestedBy?: string): Promise<void> {
    await axiosInstance.post(`/api/contest-tracker/contests/${encodeURIComponent(id)}/collect`,
      { requested_by: requestedBy || undefined, page_origin: pageOrigin() }, opts);
  },

  async editDocument(
    contestId: string,
    documentId: number,
    body: Partial<{
      status: "approved" | "removed" | "proposed";
      document_type: DocumentType | "Presentation";
      side: "Activist" | "Company";
      document_date: string;
      title: string;
      reviewed_by: string;
    }>
  ): Promise<ContestDetail & { document: ContestDocument }> {
    // The reply carries the contest's whole view (after the deck re-numbering), so the page
    // needs no second request.
    const r = await axiosInstance.patch(
      `/api/contest-tracker/contests/${encodeURIComponent(contestId)}/documents/${documentId}`,
      body,
      opts
    );
    return r.data;
  },

  // The PDF's own address, opened straight in a new tab (the route needs no auth header, like
  // the other Activist Campaigns routes). Opening a blob in a pre-opened blank tab is blocked
  // by some browsers (Edge InPrivate showed about:blank).
  documentPdfUrl(contestId: string, documentId: number): string {
    return `${activistCampaignsApiBaseURL}/api/contest-tracker/contests/${encodeURIComponent(contestId)}/documents/${documentId}/pdf`;
  },

  async documentPdf(contestId: string, documentId: number): Promise<Blob> {
    const r = await axios.get(
      `/api/contest-tracker/contests/${encodeURIComponent(contestId)}/documents/${documentId}/pdf`,
      { ...opts, responseType: "blob", headers: authHeader() }
    );
    return r.data as Blob;
  },

  async flags(accessions: string[]): Promise<Record<string, ContestFlag>> {
    if (!accessions.length) return {};
    const r = await axios.post(
      `/api/contest-tracker/flags`,
      { accessions: accessions.slice(0, 300) },
      { ...opts, headers: { "Content-Type": "application/json", ...authHeader() } }
    );
    return r.data?.flags || {};
  },
};
