import TableWrapper from "../TableWrapper";
import Table from "@/components/Base/Table";
import userLinkedinImage from "../../assets/images/logo/linkedin-profile.png";
import downloadIcon from "../../assets/images/zmh-images/download-icon.png";
import tabIcon from "../../assets/images/zmh-images/new-tab-icon.png";
import flagIcon from "../../assets/images/zmh-images/flag-icon.png";
import caseStudiesIcon from "../../assets/images/zmh-images/case_studies.svg";
import investorIcon from "../../assets/images/zmh-images/investor-icon.png";



import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";

import { useAppDispatch, useAppSelector } from "@/stores/hooks";

import {
  CompanyDashboard,
  fetchCompanyDashboard,
  setInstitution,
  setPage,
  setTempSearch,
} from "@/stores/dashboardSlice";

import { AppDispatch, RootState } from "@/stores/store";

import {
  Navigate,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";

import { Fragment, useEffect, useMemo, useReducer, useState } from "react";
import DOMPurify from "dompurify";

import { createDynamicURL, downloadFileByServer } from "@/utils/helper";
import { reportsService } from "@/services/reports";

import Tippy from "../Base/Tippy";
import clsx from "clsx";
import LoadingIcon from "../Base/LoadingIcon";
import Button from "../Base/Button";

import Lucide from "../Base/Lucide";
import { Dialog, Tab } from "../Base/Headless";

import TradingViewWidget from "../TradingViewWidget";

import AddDomainNoteModal from "../DomainNotes/AddDomainNotesModal";

import {
  searchWhaleWisdom,
  scrapeSelectedWhaleWisdom,
  generateWhaleWisdomId
} from "@/pages/AIChatbot/api";

import FormCheck from "@/components/Base/Form/FormCheck";

import { toast } from "react-toastify";
import { scrapeQuickWhaleWisdom } from "@/pages/AIChatbot/api";
import { MegaphoneOff, ChevronLeft, ChevronDown, Search } from "lucide-react";
import { domainNotesService } from "@/services/domainNotes";
import { dashboardService } from "@/services/dashboard";
import { DomainNote } from "@/types/domainNotes";
import { decryptNotesText } from "@/utils/notesCrypto";


// ✅ INTERFACE UPDATED TO ACCEPT LIFTED STATE
interface InvestorCardProps {
  onLoaded?: () => void;
  autoScrapedData?: Record<string, any>;
  pendingInvestors?: Set<string>;
}

type OwnershipYearData = {
  year?: number;
  say_on_pay_column_check?: boolean;
  holdings_data?: CompanyDashboard[];
  total_percent_ownership?: string;
  data_as_of?: string;
  analytics?: Record<string, string>;
};

type OwnershipComparisonYear = {
  matched: boolean;
  voted_against_directors: any;
  voted_against_say_on_pay: any;
  voted_against_directors_message?: string | null;
  voted_against_say_on_pay_message?: string | null;
};

type OwnershipComparisonRow = {
  institution_id?: number;
  institution_name?: string;
  percent_ownership?: string | number | null;
  proxy_advisor_influence?: string | null;
  is_doc?: boolean | number | string;
  child_institutions?: OwnershipComparisonRow[];
  [year: string]: OwnershipComparisonYear | string | number | boolean | OwnershipComparisonRow[] | null | undefined;
};

type OwnershipView = "all" | "separate";

// Our saved copy of the brochure (the PDF its summary was written from) is in the public media bucket.
// SEC's own link stops working ("No data found.") once the firm files a newer brochure, so the copy is
// shown first and SEC's link only when there is no copy.
const MEDIA_BUCKET_URL = "https://zmh-official-website-media-bucket.s3.us-east-2.amazonaws.com/";
const brochurePdfUrl = (info: any): string | null => {
  const key = typeof info?.adv_pdf_s3_url === "string" ? info.adv_pdf_s3_url.trim() : "";
  if (key.startsWith("ZMH_AI_CHATBOT/") && key.endsWith(".pdf")) {
    return MEDIA_BUCKET_URL + key.split("/").map(encodeURIComponent).join("/");
  }
  return info?.brochure_url || null;
};

const index = ({ onLoaded, autoScrapedData = {}, pendingInvestors = new Set() }: InvestorCardProps) => {

  const [isScrapingPdf, setIsScrapingPdf] = useState(false);

  const [scrapedPdfUrl, setScrapedPdfUrl] = useState<string | null>(null);

  const [scrapeMessage, setScrapeMessage] = useState<string>("");

  const location = useLocation();

  const locationPathName = location?.pathname;

  const dispatch: AppDispatch = useAppDispatch();

  const [searchParams, setSearchParams] = useSearchParams();
  const yearFromQuery = searchParams.get("year") || "";
  const ownershipView: OwnershipView =
    searchParams.get("ownership_view") === "all" ? "all" : "separate";

  const {
    dashboardDataList,
    investorCardLoading,
    page,
    tempSearch,
    percent,
  } = useAppSelector((state) => state.dashboard);

  const {
    companyGlobalSearchId,
    companyGlobalSearchName,
    companyGlobalSearchTicker,
  } = useAppSelector(
    (state: RootState) => state.authentiction
  );

  const navigate = useNavigate();

  const ticker = searchParams.get("ticker") ?? companyGlobalSearchTicker;
  const searchTicker = searchParams.get("ticker");
  const [todayDate, setTodayDate] = useState("");
  const [data, setData] = useState<CompanyDashboard>();
  const [addNoteModalVisible, setAddNoteModalVisible] = useState<boolean>(false);
  const [chartModalVisible, setChartModalVisible] = useState<boolean>(false);
  const [isViewNotesModalOpen, setIsViewNotesModalOpen] = useState(false);
  const [isOwnershipNotesLoading, setIsOwnershipNotesLoading] = useState(false);
  const [ownershipInstitutionNotes, setOwnershipInstitutionNotes] = useState<DomainNote[]>([]);
  const [activeNotesCompanyName, setActiveNotesCompanyName] = useState("");
  const [activeNotesInstitutionName, setActiveNotesInstitutionName] = useState("");
  const [validImages, setValidImages] = useState<{ [key: string]: string }>({});
  const [hasLoadingStarted, setHasLoadingStarted] = useState<boolean>(false);
  const [hasNotifiedLoaded, setHasNotifiedLoaded] = useState<boolean>(false);
  const [expandedHoldingRows, setExpandedHoldingRows] = useState<Set<string>>(new Set());
  const [directorVotesModalVisible, setDirectorVotesModalVisible] = useState<boolean>(false);
  const [directorVotesLoading, setDirectorVotesLoading] = useState<boolean>(false);
  const [directorVotesData, setDirectorVotesData] = useState<any>(null);

  const directorVotesResults: any[] = Array.isArray(directorVotesData?.results)
    ? directorVotesData.results
    : [];
  const getDirectorVoteFundName = (row: any): string => {
    if (row?.source === "VDS") return "";
    if (row?.fund_name !== null && row?.fund_name !== undefined && row?.fund_name !== "") {
      return row.fund_name;
    }
    if (Array.isArray(row?.fund_names) && row.fund_names.length > 0) {
      return row.fund_names.join(", ");
    }
    return "";
  };
  const directorVotesHasFund = directorVotesResults.some((row) => getDirectorVoteFundName(row) !== "");
  const directorVotesHasShares = directorVotesResults.some(
    (row) => row?.shares_voted !== null && row?.shares_voted !== undefined && row?.shares_voted !== ""
  );
  const directorVotesHasNpxSource = directorVotesResults.some((row) => row?.source === "NPX");
  const directorVotesHasVdsSource = directorVotesResults.some((row) => row?.source === "VDS");

  const handleViewDirectorAgainstVotes = async (
    institutionId: number | string | undefined,
    year: number | string | undefined
  ) => {
    if (!institutionId || !companyGlobalSearchId) return;

    setDirectorVotesModalVisible(true);
    setDirectorVotesLoading(true);
    setDirectorVotesData(null);

    try {
      const { result } = await dashboardService.getDirectorAgainstWithholdVotes({
        institutionId,
        companyId: companyGlobalSearchId,
        year,
      });
      setDirectorVotesData(result);
    } catch (error) {
      console.error("Director against/withhold votes fetch error:", error);
      toast.error("Unable to load voting details for this institution.");
      setDirectorVotesData(null);
    } finally {
      setDirectorVotesLoading(false);
    }
  };

  const toggleHoldingRow = (rowKey: string) => {
    setExpandedHoldingRows((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) {
        next.delete(rowKey);
      } else {
        next.add(rowKey);
      }
      return next;
    });
  };

  const allYearData: OwnershipYearData[] = useMemo(() => {
    const data = Array.isArray((dashboardDataList as any)?.all_year_data)
      ? [...(dashboardDataList as any).all_year_data]
      : [];

    return data.sort((a, b) => Number(b?.year || 0) - Number(a?.year || 0));
  }, [dashboardDataList]);

  const latestYearData = allYearData[0];

  const [summaryModalVisible, setSummaryModalVisible] = useState<boolean>(false);
  const [summaryData, setSummaryData] = useState<any>(null);
  const [summaryLoading, setSummaryLoading] = useState<boolean>(false);
  const [showFilerModal, setShowFilerModal] = useState<boolean>(false);
  const [showAdvBrochure, setShowAdvBrochure] = useState<boolean>(false);
  const [filerOptions, setFilerOptions] = useState<any[]>([]);
  const [selectedFilerLink, setSelectedFilerLink] = useState<string>("");
  const [activeInstitutionName, setActiveInstitutionName] = useState<string>("");
  const canViewInstitutionNotes = (value: unknown) =>
    value === true || value === 1 || value === "true";

  // Helper to normalize names
  const normalizeInstitutionName = (name: string) => {
  return (name || "")
    .toLowerCase()
    // Strips out legal entities AND generic financial words so "Boothbay Fund Management" matches "Boothbay"
    .replace(
      /\b(lp|l\.p\.|llc|l\.l\.c\.|llp|l\.l\.p\.|inc|inc\.|corp|corp\.|corporation|co|co\.|company|ltd|ltd\.|management|mgt|capital|cap|partners|fund|funds|group|asset|assets|investment|investments|holdings)\b/g,
      ""
    )
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]/g, "")
    .trim();
};

const getNormalizedScrapedInfo = (name: string) => {
  if (!name) return {};

  const target = normalizeInstitutionName(name);

  const autoKey = Object.keys(autoScrapedData).find(
    (k) => normalizeInstitutionName(k) === target
  );

  return autoKey ? autoScrapedData[autoKey] : {};
};

  const handleViewOwnershipNotes = async (dashboard: CompanyDashboard) => {
    const institutionName = dashboard?.institution_name?.trim();
    const companyId = Number(dashboard?.company_id || 0);
    const institutionId = Number(dashboard?.institution_id || 0);

    if (!institutionName || !companyId || !institutionId) {
      toast.error("Unable to load notes for this institution.");
      return;
    }

    setActiveNotesInstitutionName(institutionName);
    setActiveNotesCompanyName("");
    setOwnershipInstitutionNotes([]);
    setIsOwnershipNotesLoading(true);
    setIsViewNotesModalOpen(true);

    try {
      const response = await domainNotesService.getCompanyInstitutionNotes(
        companyId,
        institutionId
      );
      const notes = Array.isArray(response?.results) ? response.results : [];
      setOwnershipInstitutionNotes(notes);
      if (notes[0]?.company_name) {
        setActiveNotesCompanyName(notes[0].company_name);
      }
    } catch (error) {
      console.error("Ownership notes fetch error:", error);
      toast.error("Unable to load notes for this institution.");
      setOwnershipInstitutionNotes([]);
    } finally {
      setIsOwnershipNotesLoading(false);
    }
  };

  // filerId is the Ownership row's WhaleWisdom id, passed through so the backend matches
  // and saves this exact filer rather than guessing one from the name.
  const handleViewSummary = async (institutionName: string | undefined, filerId?: number | string | null) => {
    if (!institutionName) return;
    
    setActiveInstitutionName(institutionName);
    const backgroundCachedData = getNormalizedScrapedInfo(institutionName);

    // 🌟 THE FIX: Directly trust the bulk Redux payload!
    // No more enforcing `.status === "success"`, as Redux drops that flag on page refresh.
    const hasSummaryText = backgroundCachedData && (backgroundCachedData.investment_strategy || backgroundCachedData.whale_wisdom_summary);
    const isScraping = backgroundCachedData?.status === "scraping" || pendingInvestors.has(institutionName);

    if (hasSummaryText && !isScraping && !backgroundCachedData.error) {
      setSummaryData(backgroundCachedData);
      setSummaryModalVisible(true);
      return; 
    }

    setSummaryLoading(true);

    try {
      const result = await searchWhaleWisdom(institutionName, filerId);
      
      if (result) {
        let strategy = result.investment_strategy || result.whale_wisdom_summary || result.adv_item4_summary;
        if (!strategy || strategy.length < 10) {
           strategy = "Overview not publicly listed on this profile.";
        }
        setSummaryData({ ...result, investment_strategy: strategy });
        setSummaryModalVisible(true);
      } else {
        toast.error("Invalid data format received from S3.");
      }
   } catch (error: any) {
      if (error.message && error.message.includes("404")) {
        try {
          const genResult = await generateWhaleWisdomId(institutionName);
          if (genResult && genResult.filers) {
            
            // Automatically scrape if exactly 1 match! No popup!
            if (genResult.filers.length === 1) {
              const data = await scrapeQuickWhaleWisdom(institutionName, genResult.filers[0].link, filerId);
              setSummaryData(data);
              setSummaryModalVisible(true);
            } else if (genResult.filers.length > 1) {

            // Show popup if multiple options
              setFilerOptions(genResult.filers);
              setSelectedFilerLink("");
              setShowFilerModal(true);
            } else {
              toast.error("No profiles found on WhaleWisdom for this investor.");
            }
          }
       } catch (genError) {
          // 🌟 UPDATED SPECIFIC ERROR MESSAGE HERE
          toast.error(`No such investor found with the name "${institutionName}" on WhaleWisdom.`);
        }
      } else {
        toast.error("An error occurred while fetching the summary.");
      }
    } finally {
      setSummaryLoading(false);
    }
  };

  const confirmFilerSelection = async () => {
    if (!selectedFilerLink) {
      toast.error("Please select a profile from the list.");
      return;
    }

    setShowFilerModal(false);
    setSummaryModalVisible(true);
    setSummaryLoading(true);

    try {
      const data = await scrapeQuickWhaleWisdom(activeInstitutionName, selectedFilerLink);
      setSummaryData(data);
    } catch (error) {
      toast.error("Failed to scrape the selected profile.");
    } finally {
      setSummaryLoading(false);
    }
  };

  // Helper to format the scraped strategy text into paragraphs and bullet points
 const renderFormattedStrategy = (text: string) => {
    if (!text || text === "Overview not publicly listed on this profile.") {
      return text;
    }

    // 🌟 FIX: Normalize literal '\n' string characters and carriage returns 
    // so the split actually works on the raw database text.
    const normalizedText = text.replace(/\\n/g, '\n').replace(/\r\n/g, '\n');

    return normalizedText.split('\n').map((line, index) => {
      const trimmedLine = line.trim();
      
      // Skip empty lines to prevent awkward spacing
      if (!trimmedLine) return null; 

      if (trimmedLine.startsWith('-')) {
        return (
          <li key={index} className="ml-4 mb-1 list-disc text-slate-700">
            {trimmedLine.substring(1).trim()}
          </li>
        );
      }
      return (
        <p key={index} className="mb-2 text-slate-700">
          {trimmedLine}
        </p>
      );
    });
  };


  // 🌟 Polling for scrape status now happens in exactly one place: the
  // parent (ZMHDashboard) already polls /poll-status via the AI-chatbot
  // API and passes the results down as `autoScrapedData`/`pendingInvestors`.
  // This component used to run its own second, independent polling loop
  // straight to `baseURL` (the main dashboard API, which has no
  // /poll-status route at all) — every tick 404'd, forever, for every
  // investor still "scraping". Removed rather than re-pointed at the
  // right host, since polling twice for the same thing was never needed.

  useEffect(() => {
    const today = new Date();
    const day = today.getDate();
    const month = today.toLocaleString("en-US", { month: "long" });
    const year = today.getFullYear();
    const formattedDate = `${month} ${day}, ${year}`;
    setTodayDate(formattedDate);
  }, []);

  useEffect(() => {
    if (companyGlobalSearchTicker !== tempSearch) {
      setSelectedYear("");
    }
    setHasLoadingStarted(false);
    setHasNotifiedLoaded(false);
  }, [companyGlobalSearchTicker, searchTicker, tempSearch]);

  useEffect(() => {
    if (investorCardLoading) {
      setHasLoadingStarted(true);
    }
  }, [investorCardLoading]);

  useEffect(() => {
    if (onLoaded && hasLoadingStarted && !investorCardLoading && !hasNotifiedLoaded) {
      onLoaded();
      setHasNotifiedLoaded(true);
    }
  }, [onLoaded, hasLoadingStarted, investorCardLoading, hasNotifiedLoaded]);

  useEffect(() => {
    const hasData = Boolean(
      dashboardDataList?.all_year_data?.length ||
      dashboardDataList?.total_year?.length ||
      dashboardDataList?.length
    );

    if (onLoaded && !investorCardLoading && !hasNotifiedLoaded && hasData) {
      onLoaded();
      setHasNotifiedLoaded(true);
    }
  }, [onLoaded, investorCardLoading, hasNotifiedLoaded, dashboardDataList]);

  const [isDownloadingOwnership, setIsDownloadingOwnership] = useState(false);

  const handleDownloadOwnership = async () => {
    if (isDownloadingOwnership) return;

    const holdingCompanyId = allYearData
      .flatMap((yearData) => yearData?.holdings_data ?? [])
      .find((holding) => holding?.company_id)?.company_id;
    const companyId = Number(holdingCompanyId || companyGlobalSearchId || 0);

    if (!companyId) {
      toast.error("Unable to download ownership data for this company.");
      return;
    }

    setIsDownloadingOwnership(true);
    try {
      const blob = await reportsService.downloadCompanyReportSheet(companyId, "ownership");
      downloadFileByServer(
        new Blob([blob], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
        `Ownership Year-on-Year Comparison${ticker ? ` (${ticker})` : ""}`
      );
    } catch (error) {
      console.error("Ownership download error:", error);
      toast.error("Failed to download ownership data.");
    } finally {
      setIsDownloadingOwnership(false);
    }
  };

  const handleGenerateReport = () => {
    if (ticker) {
      window.open(`/company-report?ticker=${encodeURIComponent(ticker)}`, "_blank");
    }
  };

  const redirectCaseStudy = (institution_name: string) => {
    navigate(`/case-studies?institution_name=${encodeURIComponent(institution_name)}`);
  };

  const openAddNotesDialog = (dashboard: CompanyDashboard) => {
    setData(dashboard);
    setAddNoteModalVisible(true)
  };

  const [selectedYear, setSelectedYear] = useState<string>(yearFromQuery);

  const getAvailableYears = () => {
    if (allYearData.length > 0) {
      return allYearData
        .map((yearData) => yearData?.year?.toString())
        .filter((year): year is string => Boolean(year));
    }

    if (!dashboardDataList?.total_year?.length) return [];
    return [...dashboardDataList.total_year]
      .map((year: any) => year.toString())
      .sort((a: string, b: string) => Number(b) - Number(a));
  };

  const activeYear =
    selectedYear?.toString() !== ""
      ? selectedYear?.toString()
      : latestYearData?.year?.toString();
  const availableYears = getAvailableYears();
  const investorHeadingCount =
    ownershipView === "all" ||
    (availableYears.length > 0 && activeYear === availableYears[0])
      ? 50
      : 20;

  const selectedYearData =
    allYearData.find((yearData) => yearData?.year?.toString() === activeYear) ||
    latestYearData;

  const displayYearData = ownershipView === "all" ? latestYearData : selectedYearData;

  const showSayOnPayColumn = selectedYearData?.say_on_pay_column_check === true;
  const isColumnGrayedOut = !showSayOnPayColumn;

  const currentHoldings: CompanyDashboard[] = useMemo(() => {
    const holdings = selectedYearData?.holdings_data;
    return Array.isArray(holdings) ? holdings : [];
  }, [selectedYearData]);

  useEffect(() => {
    const rowsWithChildren = currentHoldings.reduce<string[]>((acc, dashboard, index) => {
      if (Array.isArray(dashboard?.child_holdings_data) && dashboard.child_holdings_data.length > 0) {
        acc.push(`${dashboard.filer_id ?? dashboard.institution_name ?? "row"}-${index}`);
      }
      return acc;
    }, []);

    if (rowsWithChildren.length > 0) {
      setExpandedHoldingRows((prev) => {
        const next = new Set(prev);
        rowsWithChildren.forEach((key) => next.add(key));
        return next;
      });
    }
  }, [currentHoldings]);

  const handleOwnershipViewChange = (view: OwnershipView) => {
    setSearchParams((previousParams) => {
      const params = new URLSearchParams(previousParams);
      params.set("ownership_view", view);
      return params;
    });
  };

  const comparisonRows: OwnershipComparisonRow[] = useMemo(() => {
    const rows = (dashboardDataList as any)?.year_comparison_data;
    return Array.isArray(rows) ? rows : [];
  }, [dashboardDataList]);

  useEffect(() => {
    const rowsWithChildren = comparisonRows.reduce<string[]>((acc, holding, index) => {
      if (Array.isArray(holding?.child_institutions) && holding.child_institutions.length > 0) {
        acc.push(`${holding.institution_id ?? holding.institution_name ?? "row"}-${index}`);
      }
      return acc;
    }, []);

    if (rowsWithChildren.length > 0) {
      setExpandedHoldingRows((prev) => {
        const next = new Set(prev);
        rowsWithChildren.forEach((key) => next.add(key));
        return next;
      });
    }
  }, [comparisonRows]);

  const comparisonYears = useMemo(() => {
    const years = new Set<string>();

    comparisonRows.forEach((row) => {
      Object.keys(row).forEach((key) => {
        if (/^\d{4}$/.test(key)) years.add(key);
      });
    });

    return Array.from(years).sort((a, b) => Number(b) - Number(a));
  }, [comparisonRows]);

  // Dynamic year context for column header tooltips (no hardcoded 2024/2025).
  // The latest "expected" meeting year is the current calendar year; if it is
  // not among the available data years, displayed data falls back to the most
  // recent available year.
  const currentExpectedYear = new Date().getFullYear();
  const latestAvailableYear = (() => {
    const years = getAvailableYears()
      .map((y: string) => Number(y))
      .filter((n: number) => !isNaN(n));
    return years.length ? Math.max(...years).toString() : (currentExpectedYear - 1).toString();
  })();
  const isLatestMeetingMissing = !getAvailableYears().includes(currentExpectedYear.toString());

  useEffect(() => {
    if (yearFromQuery && yearFromQuery !== selectedYear) {
      setSelectedYear(yearFromQuery);
      return;
    }

    if (!yearFromQuery && selectedYear !== "") {
      setSelectedYear("");
    }
  }, [yearFromQuery, selectedYear]);

  const getAnalyticsData = () => {
    const analyticsData = displayYearData?.analytics;
    if (!analyticsData) return [];

    return Object.entries(analyticsData).map(([key, value]) => ({
      name: key,
      value: parseFloat(String(value).replace('%', '')),
      displayValue: String(value)
    }));
  };

  const renderVotingStatus = (value: any, message?: string, fallbackMessage?: string, onClick?: () => void) => {
    const truthy = new Set(["true", "yes", "y", "1", "t"]);
    const falsy = new Set(["false", "no", "n", "0", "f"]);
    const normalized = typeof value === "string" ? value.trim().toLowerCase() : "";

    if (
      value === true ||
      truthy.has(normalized) ||
      (Array.isArray(value) && value.length > 0) ||
      (typeof value === "number" && value > 0)
    ) {
      const tick = onClick ? (
        <div
          className="relative bg-[#FF2A2A] font-semibold flex items-center justify-center rounded-full w-5 h-5 text-[10px] text-white cursor-pointer ring-2 ring-offset-1 ring-red-200 transition-transform hover:scale-110 hover:ring-red-300"
          onClick={onClick}
        >
          &#10004;
          <span className="absolute -bottom-1 -right-1 flex items-center justify-center w-3 h-3 rounded-full bg-white shadow ring-1 ring-red-200">
            <Search className="w-2 h-2 text-[#FF2A2A]" strokeWidth={3} />
          </span>
        </div>
      ) : (
        <div className="bg-[#FF2A2A] font-semibold flex items-center justify-center rounded-full w-5 h-5 text-[10px] text-white">
          &#10004;
        </div>
      );
      return (
        <div className="flex w-full items-center justify-center">
          {onClick ? (
            <Tippy content="Click to view related voting details" options={{ theme: "light" }}>
              {tick}
            </Tippy>
          ) : (
            tick
          )}
        </div>
      );
    }

    if (
      value === false ||
      value === null ||
      value === undefined ||
      value === "" ||
      falsy.has(normalized) ||
      (Array.isArray(value) && value.length === 0) ||
      (typeof value === "number" && value === 0)
    ) {
      return null;
    }

    if (typeof value === "string") {
      return (
        <div className="flex w-full items-center justify-center text-primary">
          <Tippy content={message || fallbackMessage || "No Data"} options={{ theme: "light" }}>
            <span className="inline-flex items-center justify-center">
              <MegaphoneOff size={18} strokeWidth={1.2} absoluteStrokeWidth />
            </span>
          </Tippy>
        </div>
      );
    }

    return null;
  };

  const ANALYTICS_COLORS = ["#4F83FF", "#E74C8C", "#9B59B6", "#1ABC9C", "#F39C12"];

  return (
    <>
      {location.pathname !== "/" && (
        <Button
          onClick={() => {
            navigate("/");
          }}
          variant="primary"
          className="bg-theme-2 border-bg-theme-2 mb-4"
        >
          <ChevronLeft
            className="group-[.mode--light]:text-white text-white"
            size={18}
            strokeWidth={1.5}
          />
          Back
        </Button>
      )}
      {(dashboardDataList?.length !== 0 || investorCardLoading) && (
        <>
          <div className="p-5 mt-3.5 box">
            <div className="w-full">
              <div className="flex justify-between items-center xs:flex-col sm:flex-row py-3">
                <div className="flex min-h-7 items-center">
                  {investorCardLoading ? (
                    <div className="h-6 w-72 max-w-[70vw] animate-pulse rounded-md bg-slate-200 dark:bg-slate-700" />
                  ) : (
                    <h1 className="text-xl font-bold">
                      Top {investorHeadingCount} Investors{" "}
                      {displayYearData?.total_percent_ownership && (
                        <span className="text-lg font-bold">
                          ({displayYearData.total_percent_ownership} of shares outstanding)
                        </span>
                      )}
                    </h1>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <img alt="flag-icon" src={flagIcon} />
                  <h4 className="font-semibold mr-4">
                    History of Schedule 13D Filing
                  </h4>
                  {ownershipView === "all" && (
                    <Tippy content="Download Excel" options={{ theme: "light" }}>
                      <div
                        className={clsx(
                          "box p-[5px]",
                          isDownloadingOwnership ? "cursor-wait opacity-60" : "cursor-pointer"
                        )}
                        onClick={handleDownloadOwnership}
                      >
                        {isDownloadingOwnership ? (
                          <LoadingIcon icon="oval" className="w-[22px] h-[22px]" />
                        ) : (
                          <img alt="download-icon" src={downloadIcon} />
                        )}
                      </div>
                    </Tippy>
                  )}
                  {locationPathName === "/" && (
                    <Tippy content="Expand View" options={{ theme: "light" }}>
                      <div
                        className="box p-2 cursor-pointer"
                        onClick={() => {
                          const params = new URLSearchParams();
                          if (ticker) {
                            params.set("ticker", ticker);
                          }
                          if (ownershipView) {
                            params.set("ownership_view", ownershipView);
                          }
                          if (selectedYear) {
                            params.set("year", selectedYear);
                          }
                          navigate(`/investor-details?${params.toString()}`);
                        }}
                      >
                        <img alt="tab-icon" src={tabIcon} />
                      </div>
                    </Tippy>
                  )}
                </div>
              </div>

              <div className="mt-5">
                <div className="mb-4">
                  <Tab.Group selectedIndex={ownershipView === "separate" ? 0 : 1}>
                    <Tab.List
                      variant="boxed-tabs"
                      className="w-fit border-none bg-transparent"
                    >
                      <Tab className="active px-1 border-primary/10 first:rounded-l-[0.6rem] cursor-pointer [&[aria-selected='true']_button]:text-white [&[aria-selected='true']_button]:bg-red-800">
                        <Tab.Button
                          className="w-32 whitespace-nowrap rounded-[0.6rem] font-medium text-primary bg-primary/10 border border-primary/10 cursor-pointer"
                          as="button"
                          onClick={() => handleOwnershipViewChange("separate")}
                        >
                          Latest
                        </Tab.Button>
                      </Tab>
                      <Tab className="active px-1 border-primary/10 last:rounded-r-[0.6rem] cursor-pointer [&[aria-selected='true']_button]:text-white [&[aria-selected='true']_button]:bg-red-800">
                        <Tab.Button
                          className="w-52 whitespace-nowrap rounded-[0.6rem] font-medium text-primary bg-primary/10 border border-primary/10 cursor-pointer"
                          as="button"
                          onClick={() => handleOwnershipViewChange("all")}
                        >
                          Year-on-Year Comparison
                        </Tab.Button>
                      </Tab>
                    </Tab.List>
                  </Tab.Group>
                </div>

                <div className="grid gap-6 grid-cols-1">
                  <div className="col-span-1">
                    {ownershipView === "all" && (
                      <TableWrapper>
                        <div
                          className={clsx([
                            locationPathName === "/" && "max-h-[600px]",
                            "max-h-[60vh] overflow-y-auto overflow-x-hidden"
                          ])}
                        >
                          <Table className="table w-full table-fixed">
                            <Table.Thead className="sticky top-0 z-10 bg-header [&_tr]:bg-header [&_td]:bg-header">
                              <Table.Tr className="row bg-header">
                                <Table.Td rowSpan={2} className="cell w-[36px] px-2 text-[13px] py-2 font-semibold h-[50px] bg-header border-[#0000000D] text-[#000000B2] align-middle text-center">
                                  No.
                                </Table.Td>
                                <Table.Td rowSpan={2} className="cell w-[180px] px-3 text-[13px] py-2 font-semibold h-[50px] bg-header border-[#0000000D] text-[#000000B2] align-middle text-left">
                                  Shareholder
                                </Table.Td>
                                <Table.Td rowSpan={2} className="cell w-[88px] px-2 text-[13px] py-2 font-semibold h-[50px] bg-header border-[#0000000D] text-[#000000B2] align-middle text-center whitespace-normal leading-tight">
                                  <span
                                    id="footnote-1"
                                    className="cursor-pointer"
                                    onClick={() => {
                                      window.scrollBy({
                                        top: 350,
                                        behavior: "smooth",
                                      });
                                    }}
                                  >
                                    Current Ownership
                                    <sup
                                      className="bold-sup cursor-pointer"
                                      style={{ fontSize: "0.8em" }}
                                    >
                                      1
                                    </sup>
                                  </span>
                                </Table.Td>
                                <Table.Td rowSpan={2} className="cell w-[122px] px-2 text-[13px] py-2 font-semibold h-[50px] bg-header border-[#0000000D] text-[#000000B2] whitespace-normal leading-tight align-middle text-left">
                                  <span>Proxy Advisory Influence {displayYearData?.analytics && (
                                    <Tippy content="View Analytics Chart" options={{ theme: "light" }}>
                                      <Lucide
                                        icon="BarChart3"
                                        className="w-4 h-4 ml-1 text-primary cursor-pointer inline hover:text-primary/80"
                                        onClick={() => setChartModalVisible(true)}
                                      />
                                    </Tippy>
                                  )}
                                  </span>
                                </Table.Td>
                                {comparisonYears.map((year) => (
                                  <Table.Td
                                    key={`year-header-${year}`}
                                    colSpan={2}
                                    className="cell relative z-10 px-1 text-[13px] py-2 font-semibold h-[40px] bg-header border-[#0000000D] border-b-0 text-[#000000B2] text-center before:absolute before:bottom-[-2px] before:left-0 before:right-0 before:h-[4px] before:bg-[#f1f5f9] before:content-[''] after:absolute after:top-0 after:bottom-0 after:left-0 after:w-px after:bg-slate-300 after:content-['']"
                                  >
                                    {year}
                                  </Table.Td>
                                ))}
                              </Table.Tr>
                              <Table.Tr className="row bg-header">
                                {comparisonYears.map((year) => (
                                  <Fragment key={`year-subheader-${year}`}>
                                    <Table.Td className="cell relative z-10 w-[72px] px-1 text-[13px] py-2 font-semibold h-[50px] bg-header border-[#0000000D] text-[#000000B2] text-center whitespace-normal leading-tight before:absolute before:left-0 before:right-0 before:top-[-2px] before:h-[4px] before:bg-[#f1f5f9] before:content-[''] after:absolute after:top-0 after:bottom-0 after:left-0 after:w-px after:bg-slate-300 after:content-['']">
                                      Voted Against Directors
                                    </Table.Td>
                                    <Table.Td className="cell relative z-10 w-[72px] px-1 text-[13px] py-2 font-semibold h-[50px] bg-header border-[#0000000D] text-[#000000B2] text-center whitespace-normal leading-tight before:absolute before:left-0 before:right-0 before:top-[-2px] before:h-[4px] before:bg-[#f1f5f9] before:content-['']">
                                      Voted Against Say on Pay
                                    </Table.Td>
                                  </Fragment>
                                ))}
                              </Table.Tr>
                            </Table.Thead>
                            <Table.Tbody>
                              {investorCardLoading &&
                                Array.from({ length: 10 }).map((_, rowIdx) => (
                                  <Table.Tr key={`all-years-skeleton-${rowIdx}`} className="row [&_td]:last:border-b-0">
                                    {Array.from({ length: 4 + comparisonYears.length * 2 }).map((_, colIdx) => (
                                      <Table.Td key={colIdx} className="cell py-2 h-[50px] border-dashed dark:bg-darkmode-600">
                                        <div
                                          className="h-4 bg-gray-200 dark:bg-gray-700 rounded animate-pulse"
                                          style={{ width: `${[85, 70, 60, 75, 55, 65, 80, 50, 72][(rowIdx + colIdx) % 9]}%` }}
                                        />
                                      </Table.Td>
                                    ))}
                                  </Table.Tr>
                                ))}

                              {!investorCardLoading && comparisonRows.length === 0 && (
                                <Table.Tr className="row">
                                  <Table.Td colSpan={4 + comparisonYears.length * 2} className="py-10 text-center font-semibold text-slate-500">
                                    No Ownership data found for this company.
                                  </Table.Td>
                                </Table.Tr>
                              )}

                              {!investorCardLoading &&
                                comparisonRows.length > 0 &&
                                comparisonRows.map((holding, index) => {
                                  const scrapedInfo = getNormalizedScrapedInfo(holding?.institution_name || "");
                                  const rawProxy = holding?.proxy_advisor_influence || scrapedInfo?.proxy_influence;
                                  const dynInstId = holding?.institution_id || scrapedInfo?.institution_id || scrapedInfo?.id;
                                  const hasDocument =
                                    holding?.is_doc === true ||
                                    holding?.is_doc === 1 ||
                                    (typeof holding?.is_doc === "string" && holding.is_doc.toLowerCase() === "true");
                                  const isInternallyCovered = typeof rawProxy === "string" && rawProxy.toLowerCase().includes("internal");
                                  const isCoveredInDB = Boolean(dynInstId || hasDocument || isInternallyCovered);
                                  const isInvestorProfileLinked = hasDocument && Boolean(dynInstId);
                                  const rowKey = `${holding?.institution_id ?? holding?.institution_name ?? "row"}-${index}`;
                                  const childInstitutions = Array.isArray(holding?.child_institutions) ? holding.child_institutions : [];
                                  const hasChildren = childInstitutions.length > 0;
                                  const isRowExpanded = expandedHoldingRows.has(rowKey);

                                  return (
                                    <Fragment key={rowKey}>
                                      <Table.Tr className="row [&_td]:last:border-b-0">
                                      <Table.Td className="cell px-2 py-2 h-[50px] border-dashed dark:bg-darkmode-600 align-middle text-[13px]">
                                        <div className="flex items-center font-semibold justify-center">{index + 1}</div>
                                      </Table.Td>
                                      <Table.Td className="relative w-full px-3 py-2 border-dashed dark:bg-darkmode-600 align-middle">
                                        <div className="flex min-w-0 items-start gap-2">
                                          {hasChildren && (
                                            <button
                                              type="button"
                                              onClick={() => toggleHoldingRow(rowKey)}
                                              className="absolute -left-2 top-1/2 flex h-5 w-5 shrink-0 -translate-y-1/2 items-center justify-center rounded text-slate-500 hover:bg-slate-100"
                                            >
                                              <Lucide
                                                icon={isRowExpanded ? "ChevronUp" : "ChevronDown"}
                                                className="h-4 w-4"
                                              />
                                            </button>
                                          )}
                                          {!isCoveredInDB && (
                                            <sup
                                              className="cursor-pointer text-base absolute left-0.5 top-1/2 -translate-y-1/2 text-red-500"
                                              onClick={() => {
                                                window.scrollBy({ top: 350, behavior: "smooth" });
                                              }}
                                            >
                                              *
                                            </sup>
                                          )}
                                          <h1
                                            onClick={() => {
                                              if (isInvestorProfileLinked) {
                                                window.open(`/investor-company-details/${dynInstId}`, "_blank");
                                              }
                                            }}
                                            className={clsx([
                                              "block min-w-0 max-w-[165px] break-words whitespace-normal capitalize font-semibold leading-tight text-[13px]",
                                              isInvestorProfileLinked ? "cursor-pointer underline" : "",
                                            ])}
                                          >
                                            {holding?.institution_name}
                                          </h1>
                                        </div>
                                      </Table.Td>
                                      <Table.Td className="cell px-2 py-2 border-dashed dark:bg-darkmode-600 text-left align-middle text-[13px]">
                                        <div className="whitespace-nowrap flex items-center justify-center">
                                          {holding?.percent_ownership}%
                                        </div>
                                      </Table.Td>
                                      <Table.Td className="cell px-2 py-2 border-dashed dark:bg-darkmode-600 text-left align-middle text-[13px]">
                                        <div className="whitespace-normal break-words leading-tight text-left">
                                          {!rawProxy || rawProxy === "Not Disclosed" || rawProxy.toLowerCase() === "not disclosed" ? (
                                            <span className="text-gray-400">-</span>
                                          ) : (
                                            rawProxy
                                          )}
                                        </div>
                                      </Table.Td>
                                      {comparisonYears.map((year) => {
                                        const yearData = holding[year] as OwnershipComparisonYear | undefined;
                                        const isMatched = yearData?.matched === true;
                                        const unavailableCellClass = !isMatched ? "bg-gray-50 dark:bg-darkmode-700" : "dark:bg-darkmode-600";

                                        return (
                                          <Fragment key={`${holding?.institution_id ?? holding?.institution_name ?? "row"}-${year}`}>
                                            <Table.Td className={`cell relative px-1 py-2 border-dashed text-center align-middle after:absolute after:top-0 after:bottom-0 after:left-0 after:w-px after:bg-slate-200 after:content-[''] ${unavailableCellClass}`}>
                                              {isMatched ? (
                                                renderVotingStatus(
                                                  yearData?.voted_against_directors,
                                                  yearData?.voted_against_directors_message || undefined,
                                                  "No Data",
                                                  () => handleViewDirectorAgainstVotes(holding?.institution_id, year)
                                                )
                                              ) : (
                                                <span className="text-gray-300">—</span>
                                              )}
                                            </Table.Td>
                                            <Table.Td className={`cell px-1 py-2 border-dashed text-center align-middle ${unavailableCellClass}`}>
                                              {isMatched ? (
                                                renderVotingStatus(
                                                  yearData?.voted_against_say_on_pay,
                                                  yearData?.voted_against_say_on_pay_message || undefined,
                                                  `Say on Pay not on ballot at ${year} shareholder meeting`
                                                )
                                              ) : (
                                                <span className="text-gray-300">—</span>
                                              )}
                                            </Table.Td>
                                          </Fragment>
                                        );
                                      })}
                                      </Table.Tr>
                                      {isRowExpanded &&
                                        childInstitutions.map((child, childIndex) => {
                                          const childHasDocument =
                                            child?.is_doc === true ||
                                            child?.is_doc === 1 ||
                                            (typeof child?.is_doc === "string" && child.is_doc.toLowerCase() === "true");
                                          const childIsInvestorProfileLinked = childHasDocument && Boolean(child?.institution_id);

                                          return (
                                            <Table.Tr
                                              key={`${rowKey}-child-${child?.institution_id ?? child?.institution_name ?? childIndex}`}
                                              className="row [&_td]:last:border-b-0"
                                            >
                                              <Table.Td className="cell px-2 py-2 h-[50px] border-dashed dark:bg-darkmode-600 align-middle text-[13px]">
                                                <div className="flex items-center justify-center text-[12px] font-semibold text-slate-500">
                                                  {index + 1}.{childIndex + 1}
                                                </div>
                                              </Table.Td>
                                              <Table.Td className="relative w-full px-3 py-2 border-dashed dark:bg-darkmode-600 align-middle">
                                                <div className="pl-7">
                                                  <h1
                                                    onClick={() => {
                                                      if (childIsInvestorProfileLinked) {
                                                        window.open(`/investor-company-details/${child.institution_id}`, "_blank");
                                                      }
                                                    }}
                                                    className={clsx([
                                                      "block min-w-0 max-w-[165px] break-words whitespace-normal capitalize font-semibold leading-tight text-[13px] text-slate-700",
                                                      childIsInvestorProfileLinked ? "cursor-pointer underline" : "",
                                                    ])}
                                                  >
                                                    {child?.institution_name}
                                                  </h1>
                                                </div>
                                              </Table.Td>
                                              <Table.Td className="cell px-2 py-2 border-dashed bg-gray-50 dark:bg-darkmode-600 text-left align-middle text-[13px]">
                                                <div className="flex items-center justify-center whitespace-nowrap text-gray-300">—</div>
                                              </Table.Td>
                                              <Table.Td className="cell px-2 py-2 border-dashed bg-gray-50 dark:bg-darkmode-600 text-left align-middle text-[13px]">
                                                <div className="whitespace-normal break-words text-left leading-tight text-gray-300">—</div>
                                              </Table.Td>
                                              {comparisonYears.map((year) => {
                                                const yearData = child[year] as OwnershipComparisonYear | undefined;
                                                const isMatched = yearData?.matched === true;
                                                const unavailableCellClass = !isMatched ? "bg-gray-50 dark:bg-darkmode-700" : "dark:bg-darkmode-600";

                                                return (
                                                  <Fragment key={`${child?.institution_id ?? child?.institution_name ?? childIndex}-${year}`}>
                                                    <Table.Td className={`cell relative px-1 py-2 border-dashed text-center align-middle after:absolute after:top-0 after:bottom-0 after:left-0 after:w-px after:bg-slate-200 after:content-[''] ${unavailableCellClass}`}>
                                                      {isMatched ? (
                                                        renderVotingStatus(
                                                          yearData?.voted_against_directors,
                                                          yearData?.voted_against_directors_message || undefined,
                                                          "No Data",
                                                          () => handleViewDirectorAgainstVotes(child?.institution_id, year)
                                                        )
                                                      ) : (
                                                        <span className="text-gray-300">—</span>
                                                      )}
                                                    </Table.Td>
                                                    <Table.Td className={`cell px-1 py-2 border-dashed text-center align-middle ${unavailableCellClass}`}>
                                                      {isMatched ? (
                                                        renderVotingStatus(
                                                          yearData?.voted_against_say_on_pay,
                                                          yearData?.voted_against_say_on_pay_message || undefined,
                                                          `Say on Pay not on ballot at ${year} shareholder meeting`
                                                        )
                                                      ) : (
                                                        <span className="text-gray-300">—</span>
                                                      )}
                                                    </Table.Td>
                                                  </Fragment>
                                                );
                                              })}
                                            </Table.Tr>
                                          );
                                        })}
                                    </Fragment>
                                  );
                                })}
                            </Table.Tbody>
                          </Table>
                        </div>
                      </TableWrapper>
                    )}

                    {ownershipView === "separate" && (
                    <TableWrapper>
                      <div
                        className={clsx([
                          locationPathName === "/" &&
                          "max-h-[600px]",
                          "max-h-[60vh] overflow-y-auto overflow-x-auto"
                        ])}
                      >
                        <Table className="table w-full">
                          <Table.Thead>
                            <Table.Tr className="row">
                              <Table.Td className="cell text-[13px] py-2 font-semibold h-[50px] bg-header first:rounded-tl-[0.6rem] last:rounded-tr-[0.6rem] border-[#0000000D] text-[#000000B2]">
                                No.
                              </Table.Td>
                              <Table.Td className="cell text-[13px] py-2 font-semibold h-[50px] bg-header first:rounded-tl-[0.6rem] last:rounded-tr-[0.6rem] border-[#0000000D] text-[#000000B2] min-w-[240px]">
                                Shareholder
                              </Table.Td>
                              <Table.Td className="cell text-[13px] py-2 font-semibold h-[50px] bg-header first:rounded-tl-[0.6rem] last:rounded-tr-[0.6rem] border-[#0000000D] text-[#000000B2]">
                                <span
                                  id="footnote-1"
                                  className="cursor-pointer"
                                  onClick={() => {
                                    window.scrollBy({
                                      top: 350,
                                      behavior: "smooth",
                                    });
                                  }}
                                >
                                  Ownership
                                  <sup
                                    className="bold-sup cursor-pointer"
                                    style={{ fontSize: "0.8em" }}
                                  >
                                    1
                                  </sup>
                                </span>
                              </Table.Td>
                              <Table.Td className="cell text-[13px] py-2 font-semibold h-[50px] bg-header first:rounded-tl-[0.6rem] last:rounded-tr-[0.6rem] border-[#0000000D] text-[#000000B2] min-w-[150px] whitespace-normal leading-tight">
                                <span>Proxy Advisory Influence {displayYearData?.analytics && (
                                  <Tippy content="View Analytics Chart" options={{ theme: "light" }}>
                                    <Lucide
                                      icon="BarChart3"
                                      className="w-4 h-4 ml-1 text-primary cursor-pointer inline hover:text-primary/80"
                                      onClick={() => setChartModalVisible(true)}
                                    />
                                  </Tippy>
                                )}
                                </span>
                              </Table.Td>
                              <Table.Td className="cell text-[13px] py-2 font-semibold h-[50px] bg-header first:rounded-tl-[0.6rem] last:rounded-tr-[0.6rem] border-[#0000000D] text-[#000000B2]">
                                UN PRI Signatory
                              </Table.Td>
                              <Table.Td className="cell text-[13px] py-2 font-semibold h-[50px] bg-header first:rounded-tl-[0.6rem] last:rounded-tr-[0.6rem] border-[#0000000D] text-[#000000B2]">
                                <span
                                  id="footnote-1"
                                  className="cursor-pointer"
                                  onClick={() => {
                                    window.scrollBy({
                                      top: 350,
                                      behavior: "smooth",
                                    });
                                  }}
                                >
                                  Engaged with Company
                                  <sup
                                    className="bold-sup cursor-pointer"
                                    style={{ fontSize: "0.8em" }}
                                  >
                                    2
                                  </sup>
                                </span>
                              </Table.Td>
                              <Table.Td className="cell text-[13px] py-2 font-semibold h-[50px] bg-header first:rounded-tl-[0.6rem] last:rounded-tr-[0.6rem] border-[#0000000D] text-[#000000B2]">
                                Engagement Topic
                              </Table.Td>
                              <Table.Td className="cell text-[13px] py-2 font-semibold h-[50px] bg-header first:rounded-tl-[0.6rem] last:rounded-tr-[0.6rem] border-[#0000000D] text-[#000000B2]">
                                <div className="flex items-center justify-center gap-1">
                                  Voted Against Directors
                                  {isLatestMeetingMissing && (
                                    <Tippy content={`${currentExpectedYear} meeting not held yet. Data based on ${latestAvailableYear} voting details`} options={{ theme: "light" }}>
                                      <Lucide icon="Info" className="w-4 h-4 text-gray-600 cursor-pointer" />
                                    </Tippy>
                                  )}
                                </div>
                              </Table.Td>
                              <Table.Td className={`cell text-[13px] py-2 font-semibold h-[50px] bg-header first:rounded-tl-[0.6rem] last:rounded-tr-[0.6rem] border-[#0000000D] ${isColumnGrayedOut ? 'text-gray-400' : 'text-[#000000B2]'}`}>
                                <div className="flex items-center justify-center gap-1">
                                  Voted Against Say on Pay
                                  {(isColumnGrayedOut || isLatestMeetingMissing) && (
                                    <Tippy content={isColumnGrayedOut ? `Say on Pay not on ballot at ${activeYear || currentExpectedYear} shareholder meeting` : `${currentExpectedYear} meeting not held yet. Data based on ${latestAvailableYear} voting details`} options={{ theme: "light" }}>
                                      <Lucide icon="Info" className="w-4 h-4 text-gray-600 cursor-pointer" />
                                    </Tippy>
                                  )}
                                </div>
                              </Table.Td>
                            </Table.Tr>
                          </Table.Thead>
                          <Table.Tbody>
                            {investorCardLoading &&
                              Array.from({ length: 10 }).map((_, rowIdx) => (
                                <Table.Tr key={`skeleton-${rowIdx}`} className="row [&_td]:last:border-b-0">
                                  {Array.from({ length: 9 }).map((_, colIdx) => (
                                    <Table.Td key={colIdx} className="cell py-2 h-[50px] border-dashed dark:bg-darkmode-600">
                                      <div
                                        className="h-4 bg-gray-200 dark:bg-gray-700 rounded animate-pulse"
                                        style={{ width: `${[85, 70, 60, 75, 55, 65, 80, 50, 72][(rowIdx + colIdx) % 9]}%` }}
                                      />
                                    </Table.Td>
                                  ))}
                                </Table.Tr>
                              ))}

                            {!investorCardLoading && currentHoldings.length === 0 && (
                              <Table.Tr className="row">
                                <Table.Td colSpan={9} className="py-10 text-center font-semibold text-slate-500">
                                  No Ownership data found for this company.
                                </Table.Td>
                              </Table.Tr>
                            )}

                            {!investorCardLoading &&
                              currentHoldings.length > 0 &&
                              currentHoldings.map(
                                (dashboard: CompanyDashboard, index: number) => {
                                const rowKey = `${dashboard.filer_id ?? dashboard.institution_name ?? "row"}-${index}`;
                                const hasChildren = Array.isArray(dashboard?.child_holdings_data) && dashboard.child_holdings_data.length > 0;
                                const isRowExpanded = expandedHoldingRows.has(rowKey);
                                return (
                                <Fragment key={rowKey}>
                                  <Table.Tr
                                    className="row [&_td]:last:border-b-0"
                                  >
                                    {dashboard?.institution_name && (
                                      <>
                                        <Table.Td className="cell py-2 h-[50px] border-dashed dark:bg-darkmode-600">
                                          <div className="flex items-center font-semibold ">
                                            {index + 1}
                                          </div>
                                        </Table.Td>
      
      <Table.Td className="relative w-full min-w-[320px] px-4 py-2 pr-28">
    <div className="flex min-w-0 items-start gap-2">
        {hasChildren && (
          <button
            type="button"
            onClick={() => toggleHoldingRow(rowKey)}
            className="absolute -left-2 top-1/2 -translate-y-1/2 shrink-0 flex items-center justify-center w-5 h-5 rounded hover:bg-slate-100 text-slate-500"
          >
            <Lucide
              icon={isRowExpanded ? "ChevronUp" : "ChevronDown"}
              className="w-4 h-4"
            />
          </button>
        )}
        {/* 🌟 1. Grab the ID from either the DB OR the background scraped data */}
        {(() => {
  const name = dashboard?.institution_name;
  const scrapedInfo = getNormalizedScrapedInfo(name);
  
  // 1. Broaden the ID extraction to catch IDs that might be named differently
  const dynInstId = 
    dashboard?.institution_id || 
    scrapedInfo?.institution_id || 
    scrapedInfo?.id || 
    dashboard?.investor_profile_id;
    
  const isActivelyScraping =
    (scrapedInfo.status === "scraping" || scrapedInfo.error === "Not found in S3 cache." || pendingInvestors.has(name)) &&
    scrapedInfo.status !== "success" &&
    scrapedInfo.status !== "failed";

  // 2. NEW: Add a robust fallback check. If it's flagged as "Internal" or has a document, it IS in the DB!
  const rawProxy = scrapedInfo?.proxy_influence || dashboard?.proxy_advisor_influence;
  const isInternallyCovered = typeof rawProxy === 'string' && rawProxy.toLowerCase().includes('internal');
  const isCoveredInDB = Boolean(dynInstId || dashboard?.is_doc === true || isInternallyCovered);

  return (
    <>
      {/* 3. Use isCoveredInDB instead of just dynInstId to hide the asterisk */}
      {!isCoveredInDB && !isActivelyScraping && (
        <sup
          className="cursor-pointer text-lg absolute left-2 top-1 text-red-500"
          onClick={() => {
            window.scrollBy({ top: 350, behavior: "smooth" });
          }}
        >
          *
        </sup>
      )}
    
     <h1
  onClick={() => {
    // Only open the link if documents are available for this investor
    if (dashboard?.is_doc === true && dynInstId) {
      window.open(`/investor-company-details/${dynInstId}`, "_blank");
    }
  }}
  className={clsx([
    "block min-w-0 max-w-[260px] break-words whitespace-normal capitalize font-semibold leading-tight",
    dashboard?.is_doc === true && dynInstId ? "cursor-pointer underline" : "",
  ])}
>
  {dashboard?.institution_name}
</h1>

      {isActivelyScraping && (
         <Lucide icon="Loader2" className="w-4 h-4 ml-2 text-red-700 animate-spin inline-block" />
      )}
    </>
  );
})()}

      {dashboard?.flag_13d === true && (
        <img className="ml-2 w-3 shrink-0" alt="flag-icon" src={flagIcon} />
      )}
   {/* ========================================== */}
    {/* 2. ACTION BUTTONS (EYE ICON LOGIC)         */}
    {/* ========================================== */}
    {/* 2. SILENT ACTION TRAYS (CLEAN RENDER VIEW) */}
    {/* ========================================== */}
    <div className="absolute right-3 top-1/2 flex w-[120px] -translate-y-1/2 items-center justify-end gap-2 pl-2">
      {dashboard?.investor_profile_id || dashboard?.institution_name?.toLowerCase().includes('vanguard') ? (
        /* Show Investor Profile if it exists (or forced for Vanguard) */
        <Tippy
          content="Investor Profile"
          options={{ theme: "light" }}
          className="w-5 h-5"
          onClick={() => {
            const effectiveProfileId = dashboard?.investor_profile_id || 27;
            navigate(`/investor-profile/investor/${effectiveProfileId}?from=ownership`);
          }}
        >
          <div className="flex items-center justify-center w-6 h-6 text-primary">
            <Lucide icon="FileText" className="w-4 h-4 stroke-[1.3]" />
          </div>
        </Tippy>
      ) : (
        (() => {
          const name = dashboard?.institution_name;
                                                const scrapedInfo = getNormalizedScrapedInfo(name);
                                                
const isActivelyScraping =
  (scrapedInfo.status === "scraping" || scrapedInfo.error === "Not found in S3 cache." || pendingInvestors.has(name)) &&
  scrapedInfo.status !== "success" &&
  scrapedInfo.status !== "failed";

                                                const isInS3 = scrapedInfo && Object.keys(scrapedInfo).length > 0 && !scrapedInfo.error;
                                                const NOT_LISTED = "Overview not publicly listed on this profile.";
                                                const hasActualStrategy = scrapedInfo?.investment_strategy && scrapedInfo.investment_strategy !== NOT_LISTED;
                                                const hasActualSummary = scrapedInfo?.whale_wisdom_summary && scrapedInfo.whale_wisdom_summary !== NOT_LISTED;
                                                const hasContent = !!(scrapedInfo?.brochure_url || scrapedInfo?.adv_pdf_s3_url || hasActualStrategy || hasActualSummary);

                                                if (isActivelyScraping) {
            return (
              <Tippy content="Searching" options={{ theme: "light" }}>
                <div className="flex items-center justify-center w-6 h-6 text-primary">
                  <Lucide icon="Loader2" className="w-4 h-4 stroke-[1.5] animate-spin" />
                </div>
              </Tippy>
            );
          }

                                                if (isInS3 && hasContent) {
            return (
                                                   <div
  className="w-5 h-5"
  onClick={() => {
    if (!summaryLoading) {
      handleViewSummary(name, dashboard?.filer_id);
    }
  }}
>
  <div className="flex items-center justify-center w-6 h-6 text-primary cursor-pointer hover:text-primary/80">
    {summaryLoading && activeInstitutionName === name ? (
      <Lucide icon="Loader2" className="w-4 h-4 stroke-[1.5] animate-spin" />
    ) : (
      <Lucide icon="Info" className="w-4 h-4 stroke-[1.5]" />
    )}
  </div>
</div>
            );
          }
          return <div className="w-6 h-6" />;
        })()
      )}

  {dashboard?.case_studies_id ? (
     <Tippy
       content="Case Studies"
                                                  options={{ theme: "light" }}
                                                  className="w-6 h-6 mt-1"
                                                  onClick={() =>
                                                    redirectCaseStudy(
                                                      dashboard?.institution_name
                                                    )
                                                  }
                                                >
                                                  <div className="flex items-center justify-center w-6 h-6 text-primary">
                                                    <Lucide
                                                      icon="FileSearch2"
                                                      className="w-4 h-4 stroke-[1.5]"
                                                    />
                                                  </div>
                                                </Tippy>
                                              ) : (
                                                <div className="w-6 h-6" />
                                              )}
                                              {canViewInstitutionNotes(dashboard?.notes) ? (
                                                <Tippy
                                                  content="View Notes"
                                                  options={{ theme: "light" }}
                                                  className="w-6 h-6 mt-1"
                                                  onClick={() => handleViewOwnershipNotes(dashboard)}
                                                >
                                                  <div className="flex items-center justify-center w-6 h-6 text-primary cursor-pointer">
                                                    {isOwnershipNotesLoading &&
                                                    activeNotesInstitutionName === dashboard?.institution_name ? (
                                                      <Lucide icon="Loader2" className="w-4 h-4 stroke-[1.5] animate-spin" />
                                                    ) : (
                                                      <Lucide icon="NotebookPen" className="w-4 h-4 stroke-[1.5]" />
                                                    )}
                                                  </div>
                                                </Tippy>
                                              ) : (
                                                <Tippy
                                                  content="Add Notes"
                                                  options={{ theme: "light" }}
                                                  className="w-6 h-6 mt-1"
                                                  onClick={() => openAddNotesDialog(dashboard)}
                                                >
                                                  <div className="flex items-center justify-center w-6 h-6 text-primary ">
                                                    <Lucide icon="Plus" className="w-4 h-4 stroke-[1.5]" />
                                                  </div>
                                                </Tippy>
                                              )}
                                            </div>
                                          </div>
                                        </Table.Td>
                                        <Table.Td className="cell py-2 border-dashed dark:bg-darkmode-600 text-left">
                                          <div className="whitespace-nowrap flex items-center justify-center">
                                            {dashboard?.percent_ownership}%
                                          </div>
                                        </Table.Td>
                                       <Table.Td className="cell py-2 border-dashed dark:bg-darkmode-600 text-left min-w-[150px]">
                                                    <div className="whitespace-normal text-left">
                                                      {(() => {
  const scrapedInfo = getNormalizedScrapedInfo(dashboard?.institution_name);
  
  // 🛠️ FIX: The manual DB edit must take precedence over the scraped info!
  const rawProxy = dashboard?.proxy_advisor_influence || scrapedInfo?.proxy_influence;

  // 2. If it's missing OR says "Not Disclosed", safely render a dash

                                                        // 2. If it's missing OR says "Not Disclosed", safely render a dash
                                                        if (!rawProxy || rawProxy === "Not Disclosed" || rawProxy.toLowerCase() === "not disclosed") {
                                                          return <span className="text-gray-400">-</span>;
                                                        }

                                                        // 3. Otherwise, return the actual ISS / GL / Internal value
                                                        return rawProxy;
                                                      })()}
                                                    </div>
                                                  </Table.Td>
                                        <Table.Td className="cell py-2 border-dashed dark:bg-darkmode-600 text-left">
                                          <div className="whitespace-nowrap ">
                                            {dashboard?.unpri_signatory ===
                                              true && (
                                                <div className="whitespace-nowrap flex items-center justify-center">
                                                  <div className="bg-[#0DDE7B] font-semibold flex items-center justify-center rounded-full w-5 h-5 text-[10px] text-white ">
                                                    &#10004;
                                                  </div>
                                                </div>
                                              )}
                                          </div>
                                        </Table.Td>

                                        <Table.Td className="cell py-2 border-dashed dark:bg-darkmode-600 text-left">
                                          {dashboard?.company_engaged ===
                                            true && (
                                              <div className="whitespace-nowrap flex items-center justify-center">
                                                <div className="bg-[#0DDE7B] font-semibold flex items-center justify-center rounded-full w-5 h-5 text-[10px] text-white ">
                                                  &#10004;
                                                </div>
                                              </div>
                                            )}
                                        </Table.Td>
                                        <Table.Td className="cell py-2 border-dashed dark:bg-darkmode-600 text-left">
                                          <div className="whitespace-nowrap flex items-center justify-center">
                                            <div className="flex space-x-2">
                                              {dashboard?.engagement_topic
                                                ?.split("")
                                                .map((char, index) => (
                                                  <div
                                                    key={index}
                                                    className={clsx([
                                                      char.toLowerCase() ===
                                                      "s" && "bg-[#F5A623]",
                                                      char.toLowerCase() ===
                                                      "e" && "bg-[#05703E]",
                                                      char.toLowerCase() ===
                                                      "g" && "bg-[#115096]",
                                                      "font-semibold flex items-center justify-center rounded-full w-6 h-6 text-[13px] text-white",
                                                    ])}
                                                  >
                                                    {char}
                                                  </div>
                                                ))}
                                            </div>
                                          </div>
                                        </Table.Td>
                                        <Table.Td className={`cell py-2 border-dashed dark:bg-darkmode-600 text-left ${hasChildren ? 'bg-gray-50' : ''}`}>
                                          {hasChildren ? (
                                            <div className="whitespace-nowrap flex items-center justify-center">
                                              <div className="text-gray-300">—</div>
                                            </div>
                                          ) : (
                                            renderVotingStatus(
                                              dashboard?.voted_against_directors,
                                              dashboard?.voted_against_directors_message,
                                              "Not disclosed in NPX",
                                              () => handleViewDirectorAgainstVotes(dashboard?.institution_id, activeYear)
                                            )
                                          )}
                                        </Table.Td>
                                        <Table.Td className={`cell py-2 border-dashed dark:bg-darkmode-600 text-left ${(isColumnGrayedOut || hasChildren) ? 'bg-gray-50' : ''}`}>
                                          {hasChildren ? (
                                            <div className="whitespace-nowrap flex items-center justify-center">
                                              <div className="text-gray-300">—</div>
                                            </div>
                                          ) : showSayOnPayColumn ? (
                                            renderVotingStatus(
                                              dashboard?.voted_against_say_on_pay,
                                              dashboard?.voted_against_say_on_pay_message,
                                              `Say on Pay not on ballot at ${activeYear || currentExpectedYear} shareholder meeting`
                                            )
                                          ) : (
                                            <div className="whitespace-nowrap flex items-center justify-center">
                                              <div className="text-gray-400">
                                                —
                                              </div>
                                            </div>
                                          )}
                                        </Table.Td>
                                      </>
                                    )}
                                  </Table.Tr>
                                  {isRowExpanded &&
                                    hasChildren &&
                                    dashboard.child_holdings_data!.map((child, childIdx) => (
                                      <Table.Tr
                                        key={`${rowKey}-child-${child?.institution_id ?? childIdx}`}
                                        className="row [&_td]:last:border-b-0"
                                      >
                                        <Table.Td className="cell py-2 h-[50px] border-dashed dark:bg-darkmode-600">
                                          <div className="flex items-center justify-center text-slate-500 text-[12px] font-semibold">
                                            {index + 1}.{childIdx + 1}
                                          </div>
                                        </Table.Td>
                                        <Table.Td className="relative w-full min-w-[320px] px-4 py-2 pr-28">
                                          <div className="pl-7">
                                            <h1
                                              onClick={() => {
                                                if (child?.is_doc === true && child?.institution_id) {
                                                  window.open(`/investor-company-details/${child.institution_id}`, "_blank");
                                                }
                                              }}
                                              className={clsx([
                                                "block max-w-[260px] break-words whitespace-normal capitalize font-semibold leading-tight text-slate-700",
                                                child?.is_doc === true && child?.institution_id ? "cursor-pointer underline" : "",
                                              ])}
                                            >
                                              {child?.institution_name}
                                            </h1>
                                          </div>
                                          <div className="absolute right-3 top-1/2 flex w-[120px] -translate-y-1/2 items-center justify-end gap-2 pl-2">
                                            {child?.investor_profile_id ? (
                                              <Tippy
                                                content="Investor Profile"
                                                options={{ theme: "light" }}
                                                className="w-5 h-5"
                                                onClick={() => navigate(`/investor-profile/investor/${child.investor_profile_id}?from=ownership`)}
                                              >
                                                <div className="flex items-center justify-center w-6 h-6 text-primary">
                                                  <Lucide icon="FileText" className="w-4 h-4 stroke-[1.3]" />
                                                </div>
                                              </Tippy>
                                            ) : (
                                              <div className="w-6 h-6" />
                                            )}
                                            {child?.case_studies_id ? (
                                              <Tippy
                                                content="Case Studies"
                                                options={{ theme: "light" }}
                                                className="w-6 h-6 mt-1"
                                                onClick={() => redirectCaseStudy(child?.institution_name)}
                                              >
                                                <div className="flex items-center justify-center w-6 h-6 text-primary">
                                                  <Lucide icon="FileSearch2" className="w-4 h-4 stroke-[1.5]" />
                                                </div>
                                              </Tippy>
                                            ) : (
                                              <div className="w-6 h-6" />
                                            )}
                                            {canViewInstitutionNotes(child?.notes) ? (
                                              <Tippy
                                                content="View Notes"
                                                options={{ theme: "light" }}
                                                className="w-6 h-6 mt-1"
                                                onClick={() => handleViewOwnershipNotes(child as CompanyDashboard)}
                                              >
                                                <div className="flex items-center justify-center w-6 h-6 text-primary cursor-pointer">
                                                  {isOwnershipNotesLoading &&
                                                  activeNotesInstitutionName === child?.institution_name ? (
                                                    <Lucide icon="Loader2" className="w-4 h-4 stroke-[1.5] animate-spin" />
                                                  ) : (
                                                    <Lucide icon="NotebookPen" className="w-4 h-4 stroke-[1.5]" />
                                                  )}
                                                </div>
                                              </Tippy>
                                            ) : (
                                              <Tippy
                                                content="Add Notes"
                                                options={{ theme: "light" }}
                                                className="w-6 h-6 mt-1"
                                                onClick={() => openAddNotesDialog(child as CompanyDashboard)}
                                              >
                                                <div className="flex items-center justify-center w-6 h-6 text-primary ">
                                                  <Lucide icon="Plus" className="w-4 h-4 stroke-[1.5]" />
                                                </div>
                                              </Tippy>
                                            )}
                                          </div>
                                        </Table.Td>
                                        <Table.Td className="cell py-2 border-dashed dark:bg-darkmode-600 text-left bg-gray-50">
                                          <div className="whitespace-nowrap flex items-center justify-center">
                                            <div className="text-gray-300">—</div>
                                          </div>
                                        </Table.Td>
                                        <Table.Td className="cell py-2 border-dashed dark:bg-darkmode-600 text-left min-w-[150px] bg-gray-50">
                                          <div className="whitespace-normal text-left">
                                            <span className="text-gray-300">—</span>
                                          </div>
                                        </Table.Td>
                                        <Table.Td className="cell py-2 border-dashed dark:bg-darkmode-600 text-left bg-gray-50">
                                          <div className="whitespace-nowrap flex items-center justify-center">
                                            <div className="text-gray-300">—</div>
                                          </div>
                                        </Table.Td>
                                        <Table.Td className="cell py-2 border-dashed dark:bg-darkmode-600 text-left bg-gray-50">
                                          <div className="whitespace-nowrap flex items-center justify-center">
                                            <div className="text-gray-300">—</div>
                                          </div>
                                        </Table.Td>
                                        <Table.Td className="cell py-2 border-dashed dark:bg-darkmode-600 text-left bg-gray-50">
                                          <div className="whitespace-nowrap flex items-center justify-center">
                                            <div className="text-gray-300">—</div>
                                          </div>
                                        </Table.Td>
                                        <Table.Td className="cell py-2 border-dashed dark:bg-darkmode-600 text-left">
                                          {renderVotingStatus(
                                            child?.voted_against_directors,
                                            child?.voted_against_directors_message,
                                            "Not disclosed in NPX",
                                            () => handleViewDirectorAgainstVotes(child?.institution_id, activeYear)
                                          )}
                                        </Table.Td>
                                        <Table.Td className={`cell py-2 border-dashed dark:bg-darkmode-600 text-left ${isColumnGrayedOut ? 'bg-gray-50' : ''}`}>
                                          {showSayOnPayColumn ? (
                                            renderVotingStatus(
                                              child?.voted_against_say_on_pay,
                                              child?.voted_against_say_on_pay_message,
                                              `Say on Pay not on ballot at ${activeYear || currentExpectedYear} shareholder meeting`
                                            )
                                          ) : (
                                            <div className="whitespace-nowrap flex items-center justify-center">
                                              <div className="text-gray-400">
                                                —
                                              </div>
                                            </div>
                                          )}
                                        </Table.Td>
                                      </Table.Tr>
                                    ))}
                                </Fragment>
                                );
                              })}
                          </Table.Tbody>
                        </Table>
                      </div>
                    </TableWrapper>
                    )}
                  </div>

                </div>

              </div>
            </div>

            <footer className="!pt-3">
              <div className="flex items-start justify-between">
                <div>
                  <span className="!pt-3 flex items-center relative">

                    <sup
                      className="cursor-pointer ml-1"
                      style={{ fontSize: "0.8em" }}
                    >
                      1
                    </sup>
                    <p id="footnote" className="">
                      Source: Whalewisdom. Data as of{" "}
                      {displayYearData?.data_as_of || todayDate}
                    </p>
                  </span>
                  {ownershipView === "separate" && (
                    <span className="!pt-3 flex items-center ">
                      <sup
                        className="cursor-pointer ml-1"
                        style={{ fontSize: "0.8em" }}
                      >
                        2
                      </sup>
                      <p id="footnote">
                        As disclosed by the investor in the last three years.
                      </p>
                    </span>
                  )}
                </div>

                <div>
                  <span className="!pt-3 flex items-center relative justify-end">

                    <sup
                      className="cursor-pointer ml-1"
                      style={{ fontSize: "0.8em" }}
                    >
                      *
                    </sup>
                    <p id="footnote" className="">
                      Not in ZMH coverage universe.

                    </p>
                  </span>
                </div>
              </div>
            </footer>
          </div>
        </>
      )}

      {dashboardDataList?.length === 0 && !investorCardLoading && (
        <div className="h-52 p-5 mt-3.5 box bg-white flex items-center justify-center">
          <h1 className="font-semibold"> Investors Records Not Found..</h1>
        </div>
      )}

      {isViewNotesModalOpen && (
        <Dialog
          size="xl"
          open={isViewNotesModalOpen}
          onClose={() => {
            setIsViewNotesModalOpen(false);
          }}
        >
          <Dialog.Panel className="relative flex h-[82vh] w-[95vw] max-w-[1180px] flex-col overflow-hidden rounded-[28px] border border-slate-200 bg-white shadow-xl">
            <button
              type="button"
              aria-label="Close notes modal"
              className="absolute right-6 top-6 z-20 flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-300 shadow-md transition hover:bg-slate-50 hover:text-slate-500"
              onClick={() => setIsViewNotesModalOpen(false)}
            >
              <Lucide icon="X" className="h-5 w-5" />
            </button>
            <Dialog.Title className="sr-only">
              Ownership notes for {activeNotesInstitutionName}
            </Dialog.Title>
            <Dialog.Description className="min-h-0 flex-1 bg-slate-50/80 p-5">
              <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-sm">
                <div className="border-b border-slate-200 bg-slate-50 px-6 pb-5 pt-8">
                  <div className="min-w-0 pr-16">
                    {activeNotesCompanyName || ownershipInstitutionNotes[0]?.company_name ? (
                      <h3 className="text-[18px] font-semibold tracking-[0.01em] text-slate-800 sm:text-[20px]">
                        {activeNotesCompanyName || ownershipInstitutionNotes[0]?.company_name}
                      </h3>
                    ) : (
                      <div className="h-7 w-64 animate-pulse rounded-lg bg-slate-200" />
                    )}
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-3 py-1 text-sm font-medium text-slate-600 shadow-sm">
                        {activeNotesInstitutionName}
                      </span>
                      <span className="inline-flex items-center rounded-full border border-primary/15 bg-primary/[0.06] px-3 py-1 text-sm font-semibold text-primary shadow-sm">
                        {ownershipInstitutionNotes.length} {ownershipInstitutionNotes.length === 1 ? "note" : "notes"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="min-h-0 flex-1 overflow-hidden bg-white">
                  {isOwnershipNotesLoading ? (
                    <div className="space-y-4 p-6">
                      <div className="h-36 animate-pulse rounded-2xl border border-slate-200 bg-slate-50" />
                      <div className="h-36 animate-pulse rounded-2xl border border-slate-200 bg-slate-50" />
                      <div className="h-36 animate-pulse rounded-2xl border border-slate-200 bg-slate-50" />
                    </div>
                  ) : ownershipInstitutionNotes.length > 0 ? (
                    <div className="flex h-full min-h-0 flex-col">
                      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
                        {ownershipInstitutionNotes.map((item) => (
                          <div
                            key={item.id}
                            className="mb-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm last:mb-0"
                          >
                            <div>
                              <div
                                className="prose max-w-none text-sm leading-7 text-slate-700"
                                dangerouslySetInnerHTML={{
                                  __html: DOMPurify.sanitize(decryptNotesText(item.notes)),
                                }}
                              />
                              <div className="mt-4 flex justify-end">
                                <div className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-500">
                                  {item.created_by_name
                                    ? `By ${item.created_by_name} • ${item.formatted_date || item.date_updated || item.date}`
                                    : item.formatted_date || item.date_updated || item.date}
                                </div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="flex h-full min-h-[320px] flex-col items-center justify-center px-6 text-center text-slate-500">
                      <Lucide icon="FileText" className="mb-4 h-14 w-14 text-slate-300" />
                      <div className="text-base font-semibold text-slate-600">No notes found</div>
                      <div className="mt-1 text-sm text-slate-400">
                        There are no notes available for this institution and company.
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </Dialog.Description>
          </Dialog.Panel>
        </Dialog>
      )}

      {addNoteModalVisible && (
        <AddDomainNoteModal
          mode="add"
          addNoteModalVisible={addNoteModalVisible}
          setAddNoteModalVisible={setAddNoteModalVisible}
          title="Create New Note"
          data={data}
          fetchData={async () => {}}
          noteModule={false}
        />
      )}

      {/* --- START OF INVESTOR SUMMARY MODAL --- */}
      <Dialog size="xl" open={summaryModalVisible} onClose={() => setSummaryModalVisible(false)}>
        <Dialog.Panel className="p-0 bg-slate-50/50 overflow-hidden">
          
          <Dialog.Title className="p-6 bg-white border-b border-slate-200 relative m-0">
            <div className="pr-10">
              <h2 className="text-2xl font-semibold text-slate-700">{activeInstitutionName}</h2>
              <div className="text-sm text-slate-500 mt-2">
                <span className="font-bold text-slate-600">Last updated:</span> {new Date().toLocaleString('default', { month: 'long', year: 'numeric' })}
              </div>
            </div>
            <div onClick={() => setSummaryModalVisible(false)} className="absolute top-6 right-6 cursor-pointer hover:bg-slate-100 p-2 rounded-full transition-colors">
              <Lucide icon="X" className="w-6 h-6 text-slate-400" />
            </div>
          </Dialog.Title>

          <Dialog.Description className="p-6 bg-slate-50 m-0 max-h-[85vh] overflow-y-auto">
            {summaryLoading ? (
              <div className="flex flex-col items-center justify-center py-20">
                <LoadingIcon color="#800000" icon="three-dots" className="w-12 h-12" />
                <p className="text-slate-500 mt-4 animate-pulse">Scraping SEC and WhaleWisdom data...</p>
              </div>
            ) : summaryData ? (
              <div className="bg-white border border-slate-200 rounded-md shadow-sm flex flex-col gap-6">
                
                <div className="p-6 pb-0">
                  <div className="flex items-center gap-2 mb-3">
                    
                    <Lucide 
                      icon={summaryData.summary_source === "whalewisdom" ? "Globe" : "Briefcase"} 
                      className="w-5 h-5 text-red-800" 
                    />
                    
                    <h3 className="text-lg font-bold text-slate-800">
                      {summaryData.summary_source === "whalewisdom" 
                        ? "Investor Overview (WhaleWisdom)" 
                        : "Investment Strategy (SEC Form ADV)"}
                    </h3>
                    
                  </div>

                <div className="flex items-center gap-3 mb-4 flex-wrap">
              
              {/* 🌟 NEW: REGION BADGE */}
              {summaryData.region && (
                <div className="px-3 py-1 rounded-md bg-slate-100 border border-slate-200">
                  <span className="text-xs font-semibold text-slate-500 uppercase">
                    Region
                  </span>
                  <div className="text-sm font-bold text-slate-800 mt-1">
                    {summaryData.region}
                  </div>
                </div>
              )}


              {/* EXISTING PROXY INFLUENCE BADGE */}
           
              {(summaryData.adv_pdf_s3_url || summaryData.brochure_url) && 
               summaryData.proxy_influence && 
               summaryData.proxy_influence !== "Not Disclosed" && (
                <div className="px-3 py-1 rounded-md bg-slate-100 border border-slate-200">
                  <span className="text-xs font-semibold text-slate-500 uppercase">
                    Proxy Influence
                  </span>
                  <div className="text-sm font-bold text-slate-800 mt-1">
                    {summaryData.proxy_influence}
                  </div>
                </div>
              )}

            </div>
                 {/* Replace the old <p> tag with this block */}
<div className="text-slate-600 text-base leading-relaxed bg-slate-50 p-4 rounded-md border border-slate-100">
  {renderFormattedStrategy(
    summaryData.investment_strategy && summaryData.investment_strategy !== "Overview not publicly listed on this profile."
      ? summaryData.investment_strategy
      : (summaryData.whale_wisdom_summary || "Overview not publicly listed on this profile.")
  )}
</div>
                </div>

                <div className="border-t border-slate-100 mt-4">



  {(brochurePdfUrl(summaryData) || summaryData.brochure_page_url) && (
  <div>
    {/* HEADER */}
    <div
      onClick={() => setShowAdvBrochure(!showAdvBrochure)}
      className="flex items-center justify-between p-6 cursor-pointer hover:bg-slate-50 transition-all"
    >
      <div className="flex items-center gap-2">
        <Lucide icon="FileText" className="w-5 h-5 text-red-800" />
        <h3 className="text-lg font-bold text-slate-800">
          SEC Form ADV Part 2 Brochure
        </h3>
      </div>
      <ChevronDown
        className={`w-5 h-5 text-slate-500 transition-transform duration-300 ${
          showAdvBrochure ? "rotate-180" : ""
        }`}
      />
    </div>
    {/* COLLAPSIBLE CONTENT */}
    {showAdvBrochure && (
      <div className="px-6 pb-6">
        {brochurePdfUrl(summaryData) ? (
          <div className="border border-slate-200 rounded-md overflow-hidden bg-slate-100 shadow-inner">
            <iframe
              src={brochurePdfUrl(summaryData)}
              width="100%"
              height="600px"
              title="SEC Brochure PDF"
              className="w-full"
            />
          </div>
        ) : (
          <div className="p-4 bg-blue-50 border border-blue-200 rounded-md flex items-start gap-3">
            <Lucide icon="ExternalLink" className="w-6 h-6 text-blue-700 mt-0.5 shrink-0" />
            <div>
              <h4 className="text-sm font-bold text-blue-900 mb-1">
                Brochure Page Available
              </h4>
              <p className="text-sm text-blue-800 font-medium mb-2">
                {summaryData.iapd_message ||
                  "Direct PDF preview is unavailable, but the IAPD brochure page is available."}
              </p>
              <a
                href={summaryData.brochure_page_url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm font-semibold text-blue-700 underline"
              >
                Open IAPD brochure page
              </a>
            </div>
          </div>
        )}
      </div>
    )}
  </div>
  )}


              </div>
            </div>
            ) : (
              <p className="text-center text-slate-500 py-10">No summary data available.</p>
            )}
          </Dialog.Description>

        </Dialog.Panel>
      </Dialog>

      {/* Chart Modal */}
      <Dialog size="lg" open={chartModalVisible} onClose={() => setChartModalVisible(false)}>
        <Dialog.Panel>
          <Dialog.Title>
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-semibold">{companyGlobalSearchName}</h2>
                <p className="text-sm text-slate-600 mt-1">Top {investorHeadingCount} Investors: Proxy Influence Analysis</p>
              </div>
              <div
                onClick={() => setChartModalVisible(false)}
                className="cursor-pointer hover:bg-gray-100 p-2 rounded absolute top-4 right-6 z-10"
              >
                <Lucide icon="X" className="w-6 h-6 text-slate-400" />
              </div>
            </div>
          </Dialog.Title>
          <Dialog.Description>
            <div className="w-full">
              <div className="bg-white rounded-lg">
                <div className="flex items-center justify-center">
                  <div className="w-[560px]">
                    <div className="h-[280px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={getAnalyticsData()}
                            cx="50%"
                            cy="50%"
                            outerRadius={100}
                            innerRadius={50}
                            startAngle={90}
                            endAngle={-270}
                            dataKey="value"
                            strokeWidth={2}
                            stroke="#ffffff"
                            labelLine={false}
                          >
                            {getAnalyticsData().map((entry, index) => (
                              <Cell key={`cell-${index}`} fill={ANALYTICS_COLORS[index % ANALYTICS_COLORS.length]} />
                            ))}
                          </Pie>
                          <Tooltip
                            formatter={(value: any, name: any) => [`${value}%`, name]}
                            contentStyle={{ fontSize: 12, borderRadius: 8 }}
                          />
                          <Legend
                            layout="vertical"
                            align="right"
                            verticalAlign="middle"
                            iconType="circle"
                            iconSize={10}
                            formatter={(value) => <span style={{ fontSize: 12, color: '#374151' }}>{value}</span>}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </Dialog.Description>
        </Dialog.Panel>
      </Dialog>

      {/* FILER SELECTION MODAL */}
      <Dialog size="xl" open={showFilerModal} onClose={() => setShowFilerModal(false)}>
        <Dialog.Panel>
          <Dialog.Title>
            <h2 className="text-lg font-semibold">Select Whale Wisdom Profile for {activeInstitutionName}</h2>
            <div onClick={() => setShowFilerModal(false)} className="absolute top-0 right-0 mt-3 mr-3 cursor-pointer">
              <Lucide icon="X" className="w-8 h-8 text-slate-400" />
            </div>
          </Dialog.Title>

          <Dialog.Description className="p-4 max-h-[60vh] overflow-y-auto">
            {filerOptions.length === 0 ? (
              <p className="text-slate-500 text-center py-4">No profiles found on WhaleWisdom.</p>
            ) : (
              <div className="overflow-x-auto border rounded-md">
                <table className="w-full text-left text-sm text-slate-700">
                  <thead className="bg-slate-100 text-slate-800 border-b">
                    <tr>
                      <th className="p-3 font-semibold w-16 text-center">Select</th>
                      <th className="p-3 font-semibold">ID</th>
                      <th className="p-3 font-semibold">Name</th>
                      <th className="p-3 font-semibold">CIK</th>
                      <th className="p-3 font-semibold">WhaleWisdom Page</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filerOptions.map((filer) => {
                      const finalUrl = filer.link?.startsWith('http') ? filer.link : `https://whalewisdom.com${filer.link}`;
                      const isSelected = selectedFilerLink === filer.link;

                      return (
                        <tr key={filer.id} className={`border-b transition-all duration-200 cursor-pointer ${isSelected ? "bg-red-50 border-l-4 border-l-red-700" : "hover:bg-slate-50"}`}>
                          <td className="p-3 text-center">
                            <FormCheck.Input
                              type="radio"
                              name="filerSelectionRadio"
                              className="cursor-pointer w-4 h-4"
                              style={{ accentColor: "#9b1b30" }}
                              checked={isSelected}
                              onChange={() => setSelectedFilerLink(filer.link)}
                            />
                          </td>
                          <td className="p-3">{filer.id}</td>
                          <td className="p-3 font-medium">{filer.name}</td>
                          <td className="p-3">{filer.cik || "N/A"}</td>
                          <td className="p-3">
                            {filer.link ? (
                              <a href={finalUrl} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline flex items-center" onClick={(e) => e.stopPropagation()}>
                                View Page <Lucide icon="ExternalLink" className="w-3 h-3 ml-1" />
                              </a>
                            ) : ("N/A")}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Dialog.Description>

          <Dialog.Footer className="flex justify-end gap-2">
            <Button type="button" variant="outline-secondary" onClick={() => setShowFilerModal(false)}>Cancel</Button>
            <Button type="button" variant="primary" onClick={confirmFilerSelection} disabled={!selectedFilerLink}>Scrape Selected Profile</Button>
          </Dialog.Footer>
        </Dialog.Panel>
      </Dialog>

      {/* DIRECTOR AGAINST/WITHHOLD VOTES MODAL */}
      <Dialog
        size="xl"
        open={directorVotesModalVisible}
        onClose={() => setDirectorVotesModalVisible(false)}
      >
        <Dialog.Panel className="p-0 bg-slate-50/50 overflow-hidden">
          <Dialog.Title className="p-6 bg-white border-b border-slate-200 relative m-0">
            <div className="pr-10">
              <h2 className="text-xl font-semibold text-slate-700">
                {directorVotesData?.institution_name || "Voting Details"}
              </h2>
              <div className="text-base font-medium text-slate-600 mt-1">
                {directorVotesData?.company_name || companyGlobalSearchName}
                {directorVotesData?.count !== undefined
                  ? ` • ${directorVotesData.count} record${directorVotesData.count === 1 ? "" : "s"}`
                  : ""}
              </div>
            </div>
            <div
              onClick={() => setDirectorVotesModalVisible(false)}
              className="absolute top-6 right-6 cursor-pointer hover:bg-slate-100 p-2 rounded-full transition-colors"
            >
              <Lucide icon="X" className="w-6 h-6 text-slate-400" />
            </div>
          </Dialog.Title>

          <Dialog.Description className="p-6 bg-slate-50 m-0 max-h-[75vh] overflow-y-auto">
            {directorVotesLoading ? (
              <div className="flex flex-col items-center justify-center py-20">
                <LoadingIcon color="#800000" icon="three-dots" className="w-12 h-12" />
              </div>
            ) : Array.isArray(directorVotesData?.results) && directorVotesData.results.length > 0 ? (
              <div className="overflow-x-auto border rounded-md bg-white">
                <table className="w-full text-left text-sm text-slate-700">
                  <thead className="bg-slate-100 text-slate-800 border-b">
                    <tr>
                      {directorVotesHasVdsSource && <th className="p-3 font-semibold">Proposal No.</th>}
                      <th className="p-3 font-semibold">Proposal</th>
                      {directorVotesHasFund && <th className="p-3 font-semibold">Fund</th>}
                      <th className="p-3 font-semibold">Vote</th>
                      {directorVotesHasShares && <th className="p-3 font-semibold">Shares Voted</th>}
                      <th className="p-3 font-semibold">Meeting Date</th>
                      {directorVotesHasNpxSource && <th className="p-3 font-semibold">Source</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {directorVotesData.results.map((row: any, index: number) => {
                      const columnCount =
                        3 +
                        (directorVotesHasVdsSource ? 1 : 0) +
                        (directorVotesHasFund ? 1 : 0) +
                        (directorVotesHasShares ? 1 : 0) +
                        (directorVotesHasNpxSource ? 1 : 0);
                      const isVds = row?.source === "VDS";
                      const isNpx = row?.source === "NPX";
                      return (
                        <Fragment key={index}>
                          <tr className="border-b last:border-b-0 hover:bg-slate-50">
                            {directorVotesHasVdsSource && (
                              <td className="p-3 align-top whitespace-nowrap">
                                {isVds ? (row?.proposal_no || "-") : "-"}
                              </td>
                            )}
                            <td className="p-3 align-top whitespace-normal break-words max-w-[320px]">
                              {row?.proposal || "-"}
                            </td>
                            {directorVotesHasFund && (
                              <td className="p-3 align-top whitespace-normal break-words">
                                {getDirectorVoteFundName(row) || "-"}
                              </td>
                            )}
                            <td className="p-3 align-top text-red-700 font-semibold whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                <span>{row?.vote || "-"}</span>
                                {row?.vote === "Split Vote" && row?.split_vote_counts && (
                                  <Tippy
                                    content={
                                      typeof row.split_vote_counts === "object"
                                        ? Object.entries(row.split_vote_counts)
                                            .map(([key, value]) => `<b>${key}:</b> ${String(value)}`)
                                            .join("<br/>")
                                        : String(row.split_vote_counts)
                                    }
                                    options={{ theme: "light", allowHTML: true }}
                                  >
                                    <span className="inline-flex items-center justify-center">
                                      <Lucide icon="Info" className="w-4 h-4 text-slate-500 cursor-pointer" />
                                    </span>
                                  </Tippy>
                                )}
                              </div>
                            </td>
                            {directorVotesHasShares && (
                              <td className="p-3 align-top whitespace-nowrap">
                                {row?.shares_voted || "-"}
                              </td>
                            )}
                            <td className="p-3 align-top whitespace-nowrap">
                              {row?.meeting_date || "-"}
                            </td>
                            {directorVotesHasNpxSource && (
                              <td className="p-3 align-top whitespace-nowrap">
                                {isNpx && row?.NPX_Link ? (
                                  <a
                                    href={row.NPX_Link}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-primary underline hover:opacity-80"
                                  >
                                    View Source
                                  </a>
                                ) : null}
                              </td>
                            )}
                          </tr>
                          {row?.rationale && (
                            <tr className="bg-red-50/60 border-b">
                              <td colSpan={columnCount} className="p-3 text-xs text-slate-600 italic">
                                <span className="font-semibold not-italic text-slate-700">Voting Rationale: </span>
                                {row.rationale}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-20 text-slate-500">
                <Lucide icon="FileText" className="mb-4 h-14 w-14 text-slate-300" />
                <div className="text-base font-semibold text-slate-600">No voting details found</div>
              </div>
            )}
          </Dialog.Description>
        </Dialog.Panel>
      </Dialog>
    </>
  );
};

export default index;