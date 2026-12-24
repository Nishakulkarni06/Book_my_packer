"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  Radio,
  RefreshCw,
  Search,
  AlertTriangle,
  MailCheck,
  MailX,
  Clock,
} from "lucide-react";
import { cn, formatDateTime } from "@/lib/utils";

interface LeadRow {
  assignmentId: string;
  leadId: string;
  customerName: string;
  mobile: string;
  city: string;
  serviceCode: string;
  serviceName: string;
  description: string;
  assignmentType: "MANDATORY" | "ROTATION";
  receivedAt: string;
  notificationStatus: "PENDING" | "SENT" | "FAILED";
  notificationError: string | null;
}

interface ProviderCardData {
  id: string;
  code: string;
  name: string;
  email: string;
  isActive: boolean;
  subscriptionStatus: string;
  servicesOffered: Array<{ code: string; name: string }>;
  monthlyQuota: number;
  usedQuota: number;
  remainingQuota: number;
  totalLeadsReceived: number;
  quotaCycleMonth: string;
  leadsPagination: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
  leads: LeadRow[];
}

interface DashboardResponse {
  ok: boolean;
  updatedAt: string;
  cycleMonth: string;
  summary: {
    totalLeads: number;
    pendingAllocations: number;
    failedNotifications: number;
    activeProviders: number;
    totalProviders: number;
    totalRemainingQuota: number;
    totalCapacity: number;
  };
  services: Array<{
    code: string;
    name: string;
    mandatoryProviderCodes: string[];
    rotatingProviderCodes: string[];
    rotationCursor: number;
  }>;
  providers: ProviderCardData[];
}

const SERVICE_FILTERS = [
  { code: "ALL", label: "All Services" },
  { code: "SERVICE_1", label: "Service 1" },
  { code: "SERVICE_2", label: "Service 2" },
  { code: "SERVICE_3", label: "Service 3" },
];

export function ProviderDashboardClient() {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [serviceFilter, setServiceFilter] = useState("ALL");
  const [page, setPage] = useState(1);

  const [streamStatus, setStreamStatus] = useState<
    "connecting" | "connected" | "reconnecting"
  >("connecting");
  const [highlightedProviders, setHighlightedProviders] = useState<Set<string>>(
    new Set()
  );

  const queryRef = useRef({ search, serviceFilter, page });
  queryRef.current = { search, serviceFilter, page };

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 280);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchDashboard = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!opts?.silent) setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          search: queryRef.current.search,
          service: queryRef.current.serviceFilter,
          page: String(queryRef.current.page),
          pageSize: "5",
        });
        const res = await fetch(`/api/dashboard?${params.toString()}`, {
          cache: "no-store",
        });
        const json = (await res.json()) as DashboardResponse;
        if (!res.ok || !json.ok) {
          throw new Error("Could not load dashboard data.");
        }
        setData(json);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to load dashboard."
        );
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // Initial load & filter changes
  useEffect(() => {
    fetchDashboard();
  }, [search, serviceFilter, page, fetchDashboard]);

  // Real-time SSE connection for zero-refresh updates
  useEffect(() => {
    let es: EventSource | null = null;
    let active = true;

    const connect = () => {
      if (!active) return;
      es = new EventSource("/api/events");

      es.addEventListener("connected", () => {
        if (!active) return;
        setStreamStatus("connected");
      });

      es.addEventListener("update", (event) => {
        if (!active) return;
        try {
          const parsed = JSON.parse((event as MessageEvent).data) as {
            eventType: string;
            payload?: { providerCodes?: string[] };
          };
          if (
            parsed.payload?.providerCodes &&
            Array.isArray(parsed.payload.providerCodes)
          ) {
            const codes = new Set(parsed.payload.providerCodes);
            setHighlightedProviders(codes);
            setTimeout(() => {
              if (active) setHighlightedProviders(new Set());
            }, 1800);
          }
        } catch {
          // ignore malformed event payload
        }
        fetchDashboard({ silent: true });
      });

      es.onerror = () => {
        if (!active) return;
        setStreamStatus("reconnecting");
      };
    };

    connect();

    // Gentle safety sync when tab regains focus
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        fetchDashboard({ silent: true });
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      active = false;
      es?.close();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [fetchDashboard]);

  const maxTotalPages =
    data?.providers.reduce(
      (max, p) => Math.max(max, p.leadsPagination.totalPages),
      1
    ) ?? 1;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Provider Testing Dashboard
          </h1>
          <p className="text-sm text-slate-600">
            All 8 providers displayed live from PostgreSQL · Cycle{" "}
            <span className="font-mono font-medium">{data?.cycleMonth ?? "—"}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset",
              streamStatus === "connected"
                ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                : "bg-amber-50 text-amber-700 ring-amber-200"
            )}
          >
            <Radio
              className={cn(
                "h-3.5 w-3.5",
                streamStatus === "connected" && "animate-pulse"
              )}
            />
            {streamStatus === "connected"
              ? "Live · Connected"
              : streamStatus === "connecting"
              ? "Connecting..."
              : "Reconnecting..."}
          </span>

          <button
            type="button"
            onClick={() => fetchDashboard({ silent: true })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Summary Stats */}
      {data && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <StatCard label="Total Leads" value={data.summary.totalLeads} />
          <StatCard
            label="Pending Allocations"
            value={data.summary.pendingAllocations}
            tone={data.summary.pendingAllocations > 0 ? "amber" : "neutral"}
          />
          <StatCard
            label="Failed Notifications"
            value={data.summary.failedNotifications}
            tone={data.summary.failedNotifications > 0 ? "rose" : "neutral"}
          />
          <StatCard
            label="Active Providers"
            value={`${data.summary.activeProviders}/${data.summary.totalProviders}`}
          />
          <StatCard
            label="Remaining Quota"
            value={`${data.summary.totalRemainingQuota}/${data.summary.totalCapacity}`}
            tone="brand"
          />
        </div>
      )}

      {/* Persistent Rotation Cursor Strip */}
      {data && data.services.length > 0 && (
        <div className="grid gap-3 md:grid-cols-3">
          {data.services.map((svc) => {
            const nextCode =
              svc.rotatingProviderCodes.length > 0
                ? svc.rotatingProviderCodes[
                    svc.rotationCursor % svc.rotatingProviderCodes.length
                  ]
                : "—";
            return (
              <div
                key={svc.code}
                className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs shadow-sm"
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900">{svc.name}</span>
                  <span className="font-mono text-[11px] text-slate-500">
                    cursor: {svc.rotationCursor}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-slate-600">
                  <span>
                    Mandatory:{" "}
                    <strong className="text-amber-700">
                      {svc.mandatoryProviderCodes
                        .map((c) => c.replace("PROVIDER_", "P"))
                        .join(", ")}
                    </strong>
                  </span>
                  <span>·</span>
                  <span>
                    Next rotation:{" "}
                    <strong className="text-brand-700">
                      {nextCode.replace("PROVIDER_", "Provider ")}
                    </strong>
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Filters Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search name, mobile, city, description..."
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {SERVICE_FILTERS.map((sf) => (
              <button
                key={sf.code}
                type="button"
                onClick={() => {
                  setServiceFilter(sf.code);
                  setPage(1);
                }}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-semibold transition",
                  serviceFilter === sf.code
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                {sf.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 border-l border-slate-200 pl-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-md border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
              aria-label="Previous page"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-[68px] text-center text-xs font-medium text-slate-600">
              Page {page} / {maxTotalPages}
            </span>
            <button
              type="button"
              disabled={page >= maxTotalPages}
              onClick={() => setPage((p) => Math.min(maxTotalPages, p + 1))}
              className="rounded-md border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
              aria-label="Next page"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Loading / Error */}
      {loading && !data && (
        <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white py-20 text-sm text-slate-500">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-brand-600" />
          Loading providers from PostgreSQL...
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <AlertTriangle className="mr-2 inline h-4 w-4" />
          {error}
        </div>
      )}

      {/* 8 Provider Cards */}
      {data && (
        <div className="grid gap-5 lg:grid-cols-2">
          {data.providers.map((provider) => {
            const pctUsed = Math.min(
              100,
              Math.round((provider.usedQuota / provider.monthlyQuota) * 100)
            );
            const isFlashing = highlightedProviders.has(provider.code);
            return (
              <section
                key={provider.id}
                className={cn(
                  "flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition",
                  !provider.isActive && "opacity-80",
                  isFlashing && "animate-lead-flash"
                )}
              >
                {/* Provider Header */}
                <div className="border-b border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-base font-bold text-slate-900">
                          {provider.name}
                        </h2>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                            provider.isActive
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-200 text-slate-700"
                          )}
                        >
                          {provider.isActive ? "Active" : "Inactive"}
                        </span>
                        <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brand-700">
                          {provider.subscriptionStatus}
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {provider.servicesOffered.map((s) => (
                          <span
                            key={s.code}
                            className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700"
                          >
                            {s.name}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="text-right text-xs text-slate-600">
                      <div>
                        Total Received:{" "}
                        <strong className="font-mono text-slate-900">
                          {provider.totalLeadsReceived}
                        </strong>
                      </div>
                      <div className="mt-0.5">
                        Monthly Quota:{" "}
                        <strong className="font-mono text-slate-900">
                          {provider.monthlyQuota}
                        </strong>
                      </div>
                    </div>
                  </div>

                  {/* Quota Bar */}
                  <div className="mt-3 space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-600">
                        Cycle Used:{" "}
                        <strong className="font-mono text-slate-900">
                          {provider.usedQuota}/{provider.monthlyQuota}
                        </strong>
                      </span>
                      <span
                        className={cn(
                          "font-semibold",
                          provider.remainingQuota === 0
                            ? "text-rose-600"
                            : provider.remainingQuota <= 2
                            ? "text-amber-600"
                            : "text-emerald-700"
                        )}
                      >
                        {provider.remainingQuota} remaining
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className={cn(
                          "h-full rounded-full transition-all duration-500",
                          provider.remainingQuota === 0
                            ? "bg-rose-500"
                            : provider.remainingQuota <= 2
                            ? "bg-amber-500"
                            : "bg-brand-600"
                        )}
                        style={{ width: `${pctUsed}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Leads Table */}
                <div className="flex-1 overflow-x-auto">
                  {provider.leads.length === 0 ? (
                    <div className="px-4 py-8 text-center text-xs text-slate-500">
                      No matching leads received yet.
                    </div>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-100 bg-white text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                        <tr>
                          <th className="px-4 py-2.5">Customer</th>
                          <th className="px-3 py-2.5">Service</th>
                          <th className="px-3 py-2.5">Requirement</th>
                          <th className="px-3 py-2.5 text-right">Received</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {provider.leads.map((lead) => (
                          <tr key={lead.assignmentId} className="hover:bg-slate-50/80">
                            <td className="px-4 py-2.5 align-top">
                              <div className="font-semibold text-slate-900">
                                {lead.customerName}
                              </div>
                              <div className="font-mono text-[11px] text-slate-500">
                                {lead.mobile}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {lead.city}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5 align-top">
                              <span className="inline-flex rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-800">
                                {lead.serviceName}
                              </span>
                              <div className="mt-1">
                                <span
                                  className={cn(
                                    "rounded px-1.5 py-0.5 text-[10px] font-semibold",
                                    lead.assignmentType === "MANDATORY"
                                      ? "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200"
                                      : "bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-200"
                                  )}
                                >
                                  {lead.assignmentType === "MANDATORY"
                                    ? "Mandatory"
                                    : "Rotation"}
                                </span>
                              </div>
                            </td>
                            <td className="max-w-[190px] px-3 py-2.5 align-top text-slate-600">
                              <p className="line-clamp-2">{lead.description}</p>
                              <div className="mt-1 flex items-center gap-1 text-[10px]">
                                {lead.notificationStatus === "SENT" ? (
                                  <span className="inline-flex items-center gap-0.5 font-medium text-emerald-700">
                                    <MailCheck className="h-3 w-3" /> Email sent
                                  </span>
                                ) : lead.notificationStatus === "FAILED" ? (
                                  <span
                                    className="inline-flex items-center gap-0.5 font-medium text-rose-600"
                                    title={lead.notificationError ?? "Email failed"}
                                  >
                                    <MailX className="h-3 w-3" /> Email failed
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-0.5 font-medium text-amber-700">
                                    <Clock className="h-3 w-3" /> Pending
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5 text-right align-top font-mono text-[10px] text-slate-500">
                              {formatDateTime(lead.receivedAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>

                {/* Card Footer */}
                <div className="border-t border-slate-100 bg-slate-50/40 px-4 py-2 text-[11px] text-slate-500">
                  Showing {provider.leads.length} of{" "}
                  {provider.leadsPagination.totalItems} matching lead(s)
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: string | number;
  tone?: "neutral" | "brand" | "amber" | "rose";
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div
        className={cn(
          "mt-1 font-mono text-xl font-bold",
          tone === "brand" && "text-brand-700",
          tone === "amber" && "text-amber-600",
          tone === "rose" && "text-rose-600",
          tone === "neutral" && "text-slate-900"
        )}
      >
        {value}
      </div>
    </div>
  );
}
