"use client";

/**
 * County Representative — OVERSIGHT dashboard.
 *
 * This is deliberately the most limited role in the system. A county rep is a
 * window, not a step in the approval chain:
 *
 *   • Timesheets reach them by nothing. Staff → Facility In-Charge → Program HR
 *     → Finance, exactly as before; no record is ever routed to a county rep.
 *   • They see ONLY timesheets that staff have already submitted (drafts are
 *     invisible) inside their OWN county.
 *   • Every action is read: view, download PDF. There is no approve, no return,
 *     no sign-off, no forwarding, and this component never writes to the store.
 *
 * The county comes from the signed session (never from a query string), so a
 * rep cannot widen their scope by editing the URL.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  LogOut,
  Eye,
  Download,
  Search,
  Clock,
  FileText,
  CheckCircle,
  Building2,
  MapPin,
  Inbox,
} from "lucide-react";
import ChangePasswordButton from "@/components/ChangePasswordButton";
import TimesheetReadOnlyView from "@/components/TimesheetReadOnlyView";
import { downloadTimesheetPDF } from "@/lib/timesheetDownload";
import type { AuthUser } from "@/lib/auth";
import {
  pullTimesheetsFromBackend,
  mergeTimesheets,
} from "@/lib/timesheetBackend";
import { type TimesheetSubmission } from "./StaffTimesheetDashboard";
import rosterData from "@/data/roster.json";

// ─── Props ───────────────────────────────────────────────────────────────────

interface CountyRepDashboardProps {
  user: AuthUser;
  onLogout: () => void;
}

// ─── Constants ───────────────────────────────────────────────────────────────

const STORAGE_KEY = "chak-timesheet-submissions";
const UNASSIGNED = "Unassigned";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** Facility → County, used when a legacy record has no `staffCounty`. */
const FACILITY_COUNTY: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  Object.values(rosterData as unknown as Record<string, any>).forEach((u) => {
    if (u?.facility && u?.county && !map[u.facility]) {
      map[u.facility] = u.county;
    }
  });
  return map;
})();

function countyOf(record: { staffCounty?: string; facility?: string }): string {
  return (
    (record.staffCounty && record.staffCounty.trim()) ||
    FACILITY_COUNTY[record.facility || ""] ||
    UNASSIGNED
  );
}

/**
 * A timesheet is "submitted" once staff has sent it for approval. `draft` is
 * the only status that has not been submitted — everything else has been, even
 * if it has since been approved or returned.
 */
function isSubmitted(s: TimesheetSubmission): boolean {
  return s.status !== "draft";
}

function statusLabel(status: string): string {
  switch (status) {
    case "pending":
      return "Awaiting In-Charge";
    case "facility_approved":
      return "Awaiting HR";
    case "approved":
      return "Approved";
    case "returned":
      return "Returned";
    default:
      return status;
  }
}

function statusPill(status: string): string {
  switch (status) {
    case "pending":
      return "bg-blue-50 text-blue-700 border-blue-200";
    case "facility_approved":
      return "bg-indigo-50 text-indigo-700 border-indigo-200";
    case "approved":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "returned":
      return "bg-red-50 text-red-700 border-red-200";
    default:
      return "bg-gray-50 text-gray-700 border-gray-200";
  }
}

function formatDate(value?: string): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString();
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function CountyRepDashboard({
  user,
  onLogout,
}: CountyRepDashboardProps) {
  const county = (user.county || "").trim();

  const [submissions, setSubmissions] = useState<TimesheetSubmission[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filterFacility, setFilterFacility] = useState("all");
  const [filterMonth, setFilterMonth] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<TimesheetSubmission | null>(null);

  // Local cache first (instant paint), then the server copy. Read-only: we
  // never push anything back, so a rep can never alter a record.
  const load = useCallback(async () => {
    let local: TimesheetSubmission[] = [];
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      if (Array.isArray(raw)) local = raw;
    } catch {
      local = [];
    }

    if (local.length > 0) {
      setSubmissions(local);
      setIsLoading(false);
    }

    const remote = (await pullTimesheetsFromBackend()) as TimesheetSubmission[];
    if (Array.isArray(remote) && remote.length > 0) {
      setSubmissions(mergeTimesheets(local, remote) as TimesheetSubmission[]);
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** Submitted records in this rep's county — the whole scope of the role. */
  const inScope = useMemo(() => {
    return submissions
      .filter((s) => s && isSubmitted(s))
      .filter((s) => {
        const c = countyOf(s);
        return county ? c.toLowerCase() === county.toLowerCase() : false;
      })
      .sort((a, b) => {
        const aTime = new Date(a.submittedAt || a.createdAt || 0).getTime();
        const bTime = new Date(b.submittedAt || b.createdAt || 0).getTime();
        return bTime - aTime;
      });
  }, [submissions, county]);

  const facilities = useMemo(() => {
    const set = new Set<string>();
    inScope.forEach((s) => s.facility && set.add(s.facility));
    return Array.from(set).sort();
  }, [inScope]);

  const months = useMemo(() => {
    const set = new Set<string>();
    inScope.forEach((s) => set.add(`${s.year}-${s.month}`));
    return Array.from(set)
      .map((key) => {
        const [year, month] = key.split("-").map(Number);
        return { key, year, month };
      })
      .sort((a, b) => b.year - a.year || b.month - a.month);
  }, [inScope]);

  // Keep a filter valid when the data changes underneath it.
  useEffect(() => {
    if (filterFacility !== "all" && !facilities.includes(filterFacility)) {
      setFilterFacility("all");
    }
  }, [facilities, filterFacility]);

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return inScope.filter((s) => {
      if (filterFacility !== "all" && s.facility !== filterFacility)
        return false;
      if (filterMonth !== "all" && `${s.year}-${s.month}` !== filterMonth)
        return false;
      if (filterStatus !== "all" && s.status !== filterStatus) return false;
      if (!term) return true;
      return [s.staffName, s.staffEmail, s.facility]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(term));
    });
  }, [inScope, filterFacility, filterMonth, filterStatus, search]);

  const stats = useMemo(() => {
    const totalHours = rows.reduce(
      (sum, s) => sum + (s.totalHoursWorked ?? 0),
      0,
    );
    const awaiting = rows.filter(
      (s) => s.status === "pending" || s.status === "facility_approved",
    ).length;
    const approved = rows.filter((s) => s.status === "approved").length;
    const returned = rows.filter((s) => s.status === "returned").length;
    return { count: rows.length, totalHours, awaiting, approved, returned };
  }, [rows]);

  const hasFilters =
    filterFacility !== "all" || filterMonth !== "all" || filterStatus !== "all";

  return (
    <div className="min-h-screen bg-gray-50">
      {/* ── Header ─────────────────────────────────────────────────────── */}
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-purple-600 shadow-lg shadow-violet-200">
              <MapPin className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-gray-900">
                County Timesheet Oversight
              </h1>
              <p className="text-sm text-gray-500">
                {county ? `${county} County` : "No county assigned"} ·{" "}
                {user.email}
              </p>
            </div>
          </div>{" "}
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1.5 rounded-full border border-violet-200 bg-violet-50 px-3 py-1 text-xs font-medium text-violet-700">
              <Eye className="h-3.5 w-3.5" /> View only — no approvals
            </span>
            <ChangePasswordButton />
            <button
              onClick={onLogout}
              className="flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
            >
              <LogOut className="h-4 w-4" /> Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-8">
        {/* ── Scope notice ─────────────────────────────────────────────── */}
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-violet-100 bg-violet-50/60 px-4 py-3">
          <Eye className="mt-0.5 h-4 w-4 shrink-0 text-violet-500" />
          <p className="text-xs leading-relaxed text-violet-800">
            You can view timesheets that staff in{" "}
            <span className="font-semibold">{county || "your county"}</span>{" "}
            have submitted, and download them. Draft timesheets are not shown.
            Approvals are handled by the Facility In-Charge and Program HR —
            nothing is sent to you and you cannot approve, return or edit a
            record.
          </p>
        </div>

        {/* ── Stats ────────────────────────────────────────────────────── */}
        <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat
            icon={<FileText className="h-4 w-4" />}
            label="Submitted Timesheets"
            value={String(stats.count)}
            tone="violet"
          />
          <Stat
            icon={<Clock className="h-4 w-4" />}
            label="Total Hours"
            value={stats.totalHours.toFixed(1)}
            tone="amber"
          />
          <Stat
            icon={<Building2 className="h-4 w-4" />}
            label="Awaiting Approval"
            value={String(stats.awaiting)}
            tone="blue"
          />
          <Stat
            icon={<CheckCircle className="h-4 w-4" />}
            label="Fully Approved"
            value={String(stats.approved)}
            tone="emerald"
          />
        </div>

        {/* ── Records ──────────────────────────────────────────────────── */}
        <div className="rounded-2xl border border-gray-200 bg-white shadow-sm">
          <div className="flex flex-col gap-4 border-b border-gray-100 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-gray-900">
                  Submitted Timesheets
                </h2>
                <p className="text-sm text-gray-500">
                  Everything staff in your county have sent for approval.
                </p>
              </div>
              <button
                onClick={load}
                className="flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50"
              >
                Refresh
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search staff or facility..."
                  className="w-full rounded-lg border border-gray-200 py-2 pl-9 pr-3 text-sm text-gray-800 placeholder-gray-400 focus:border-violet-400 focus:outline-none focus:ring-2 focus:ring-violet-100"
                />
              </div>
              <select
                value={filterFacility}
                onChange={(e) => setFilterFacility(e.target.value)}
                className="rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 focus:border-violet-400 focus:outline-none focus:ring-2 focus:ring-violet-100"
              >
                <option value="all">All Facilities</option>
                {facilities.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
              <select
                value={filterMonth}
                onChange={(e) => setFilterMonth(e.target.value)}
                className="rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 focus:border-violet-400 focus:outline-none focus:ring-2 focus:ring-violet-100"
              >
                <option value="all">All Months</option>
                {months.map((m) => (
                  <option key={m.key} value={m.key}>
                    {MONTHS[m.month]} {m.year}
                  </option>
                ))}
              </select>
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 focus:border-violet-400 focus:outline-none focus:ring-2 focus:ring-violet-100"
              >
                <option value="all">All Statuses</option>
                <option value="pending">Awaiting In-Charge</option>
                <option value="facility_approved">Awaiting HR</option>
                <option value="approved">Approved</option>
                <option value="returned">Returned</option>
              </select>
            </div>

            {hasFilters && (
              <button
                onClick={() => {
                  setFilterFacility("all");
                  setFilterMonth("all");
                  setFilterStatus("all");
                  setSearch("");
                }}
                className="self-start text-xs font-medium text-violet-600 hover:text-violet-700"
              >
                Clear filters
              </button>
            )}
          </div>

          {isLoading ? (
            <div className="p-10 text-center text-sm text-gray-500">
              Loading submitted timesheets…
            </div>
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center gap-3 p-12 text-center">
              <Inbox className="h-10 w-10 text-gray-300" />
              <p className="text-sm font-medium text-gray-700">
                No submitted timesheets
              </p>
              <p className="max-w-md text-xs text-gray-500">
                {county
                  ? `Nothing has been submitted from ${county} County yet${hasFilters ? " matching these filters" : ""}.`
                  : "Your account has no county assigned — ask Program HR to set one."}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-gray-100 bg-gray-50/60 text-xs uppercase tracking-wide text-gray-500">
                  <tr>
                    <th className="px-5 py-3 font-medium">Staff</th>
                    <th className="px-5 py-3 font-medium">Facility</th>
                    <th className="px-5 py-3 font-medium">Period</th>
                    <th className="px-5 py-3 font-medium">Hours</th>
                    <th className="px-5 py-3 font-medium">Submitted</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {rows.map((row) => (
                    <tr key={row.id} className="hover:bg-gray-50/60">
                      <td className="px-5 py-3">
                        <p className="font-medium text-gray-900">
                          {row.staffName}
                        </p>
                        <p className="text-xs text-gray-500">
                          {row.staffEmail}
                        </p>
                      </td>
                      <td className="px-5 py-3 text-gray-700">
                        {row.facility || "—"}
                      </td>
                      <td className="px-5 py-3 text-gray-700">
                        {MONTHS[row.month]} {row.year}
                      </td>
                      <td className="px-5 py-3 font-medium text-gray-900">
                        {(row.totalHoursWorked ?? 0).toFixed(1)}h
                      </td>
                      <td className="px-5 py-3 text-gray-700">
                        {formatDate(row.submittedAt)}
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusPill(row.status)}`}
                        >
                          {statusLabel(row.status)}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex justify-end gap-2">
                          <button
                            onClick={() => setSelected(row)}
                            className="flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50"
                          >
                            <Eye className="h-3.5 w-3.5" /> View
                          </button>
                          <button
                            onClick={() => downloadTimesheetPDF(row)}
                            className="flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50"
                          >
                            <Download className="h-3.5 w-3.5" /> PDF
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>

      {/* Read-only detail: no onApprove / onReturn is ever passed. */}
      {selected && (
        <TimesheetReadOnlyView
          submission={selected}
          role="county_rep"
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

// ─── Stat card ───────────────────────────────────────────────────────────────

const TONES: Record<string, string> = {
  violet: "bg-violet-50 text-violet-600",
  amber: "bg-amber-50 text-amber-600",
  blue: "bg-blue-50 text-blue-600",
  emerald: "bg-emerald-50 text-emerald-600",
};

function Stat({
  icon,
  label,
  value,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  tone: keyof typeof TONES;
}) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
      <div className="flex items-center gap-2">
        <span
          className={`flex h-8 w-8 items-center justify-center rounded-lg ${TONES[tone]}`}
        >
          {icon}
        </span>
        <p className="text-xs font-medium uppercase tracking-wide text-gray-500">
          {label}
        </p>
      </div>
      <p className="mt-3 text-2xl font-bold text-gray-900">{value}</p>
    </div>
  );
}
