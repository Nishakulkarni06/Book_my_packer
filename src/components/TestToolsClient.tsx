"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  CreditCard,
  Loader2,
  Lock,
  LogOut,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
  Zap,
} from "lucide-react";
import { cn, formatDateTime, formatINR } from "@/lib/utils";

interface OverviewResponse {
  ok: boolean;
  updatedAt: string;
  cycleMonth: string;
  stats: {
    totalLeads: number;
    distributedLeads: number;
    pendingLeads: number;
    failedNotifications: number;
  };
  providers: Array<{
    code: string;
    name: string;
    email: string;
    isActive: boolean;
    subscriptionStatus: string;
    monthlyQuota: number;
    usedQuota: number;
    remainingQuota: number;
    totalLeadsReceived: number;
    services: string[];
  }>;
  allocationRules: Array<{
    serviceCode: string;
    serviceName: string;
    requiredTotal: number;
    mandatoryProviderCodes: string[];
    rotatingProviderCodes: string[];
    rotationCursor: number;
    nextUpCode: string | null;
    lastAllocatedAt: string | null;
  }>;
  pendingLeads: Array<{
    id: string;
    customerName: string;
    mobile: string;
    city: string;
    serviceName: string;
    pendingReason: string | null;
    allocationAttempts: number;
    createdAt: string;
  }>;
  failedNotifications: Array<{
    id: string;
    leadId: string;
    customerName: string;
    serviceName: string;
    providerName: string;
    recipient: string;
    status: string;
    attempts: number;
    lastError: string | null;
    lastAttemptAt: string | null;
  }>;
  recentPayments: Array<{
    id: string;
    orderReference: string;
    providerCode: string;
    providerName: string;
    amountInPaise: number;
    status: string;
    subscriptionStatus: string;
    quotaResetApplied: boolean;
    failureReason: string | null;
    createdAt: string;
  }>;
  paymentEvents: Array<{
    id: string;
    eventId: string | null;
    eventType: string;
    providerName: string | null;
    orderReference: string | null;
    signatureValid: boolean;
    processingStatus: string;
    message: string | null;
    processedAt: string;
  }>;
}

interface ActionResult {
  title: string;
  tone: "success" | "warning" | "error" | "info";
  summary: string;
  raw?: unknown;
  timestamp: string;
}

export function TestToolsClient({
  initialAuthorized,
}: {
  initialAuthorized: boolean;
}) {
  const [authorized, setAuthorized] = useState(initialAuthorized);
  const [passcode, setPasscode] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<ActionResult | null>(null);

  const [leadService, setLeadService] = useState("RANDOM");
  const [simFailEmail, setSimFailEmail] = useState(false);
  const [webhookProvider, setWebhookProvider] = useState("PROVIDER_1");

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/test-tools/overview", { cache: "no-store" });
      if (res.status === 401) {
        setAuthorized(false);
        return;
      }
      const json = (await res.json()) as OverviewResponse;
      if (json.ok) {
        setOverview(json);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authorized) {
      loadOverview();
    }
  }, [authorized, loadOverview]);

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await fetch("/api/test-tools/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passcode }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setAuthError(data.message ?? "Invalid passcode.");
        return;
      }
      setPasscode("");
      setAuthorized(true);
    } catch {
      setAuthError("Network error while verifying passcode.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/test-tools/auth", { method: "DELETE" });
    setAuthorized(false);
    setOverview(null);
    setLastResult(null);
  }

  async function runGenerateLeads(count: number) {
    const key = `gen-${count}`;
    setBusyAction(key);
    try {
      const res = await fetch("/api/test-tools/generate-leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          count,
          serviceCode: leadService,
          simulateNotificationFailure: simFailEmail,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setLastResult({
          title: `Generate ${count} Lead(s) Failed`,
          tone: "error",
          summary: data.message ?? "Request failed.",
          raw: data,
          timestamp: new Date().toISOString(),
        });
        return;
      }

      const s = data.summary;
      setLastResult({
        title: `Generated ${count} Lead(s) Simultaneously (${data.durationMs}ms)`,
        tone: s.errors > 0 ? "error" : s.pending > 0 || s.failedNotifications > 0 ? "warning" : "success",
        summary: `Distributed: ${s.distributed} · Pending Allocation: ${s.pending} · Duplicates Blocked: ${s.duplicates} · Failed Emails: ${s.failedNotifications} · Errors: ${s.errors}`,
        raw: data,
        timestamp: new Date().toISOString(),
      });
      await loadOverview();
    } finally {
      setBusyAction(null);
    }
  }

  async function runWebhookAction(
    action: "SUCCESS" | "FAILED" | "DUPLICATE" | "INVALID_SIGNATURE"
  ) {
    const key = `wh-${action}`;
    setBusyAction(key);
    try {
      const res = await fetch("/api/test-tools/simulate-webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          providerCode: webhookProvider,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setLastResult({
          title: `Webhook ${action} Error`,
          tone: "error",
          summary: data.message ?? "Webhook test failed.",
          raw: data,
          timestamp: new Date().toISOString(),
        });
        return;
      }

      const statusTone =
        action === "SUCCESS"
          ? "success"
          : action === "DUPLICATE" || action === "FAILED"
          ? "warning"
          : "info";

      setLastResult({
        title: `Webhook Test: ${action} (HTTP ${data.webhookHttpStatus})`,
        tone: statusTone,
        summary: data.result?.message ?? "Completed.",
        raw: data,
        timestamp: new Date().toISOString(),
      });
      await loadOverview();
    } finally {
      setBusyAction(null);
    }
  }

  async function handleToggleProvider(code: string, nextActive: boolean) {
    setBusyAction(`toggle-${code}`);
    try {
      const res = await fetch("/api/test-tools/toggle-provider", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerCode: code, isActive: nextActive }),
      });
      const data = await res.json();
      setLastResult({
        title: "Provider Status Updated",
        tone: data.ok ? "info" : "error",
        summary: data.message ?? "Updated.",
        raw: data,
        timestamp: new Date().toISOString(),
      });
      await loadOverview();
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRetryNotifications() {
    setBusyAction("retry-notif");
    try {
      const res = await fetch("/api/test-tools/retry-notifications", {
        method: "POST",
      });
      const data = await res.json();
      setLastResult({
        title: "Retry Failed Notifications",
        tone: data.ok ? "success" : "error",
        summary: data.message ?? "Retry completed.",
        raw: data,
        timestamp: new Date().toISOString(),
      });
      await loadOverview();
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRetryPendingLeads() {
    setBusyAction("retry-pending");
    try {
      const res = await fetch("/api/test-tools/retry-pending-leads", {
        method: "POST",
      });
      const data = await res.json();
      setLastResult({
        title: "Retry Pending Allocations",
        tone: data.ok ? (data.distributed > 0 ? "success" : "warning") : "error",
        summary: data.message ?? "Retry completed.",
        raw: data,
        timestamp: new Date().toISOString(),
      });
      await loadOverview();
    } finally {
      setBusyAction(null);
    }
  }

  if (!authorized) {
    return (
      <div className="mx-auto max-w-md py-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white">
            <Lock className="h-5 w-5" />
          </div>
          <h1 className="text-xl font-bold text-slate-900">
            Protected Test Tools
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            This console can trigger payment webhook simulations, concurrency
            stress tests, and provider toggles. Enter your{" "}
            <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs">
              TEST_TOOLS_SECRET
            </code>{" "}
            passcode to unlock.
          </p>

          <form onSubmit={handleUnlock} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="passcode"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
              >
                Admin Passcode
              </label>
              <input
                id="passcode"
                type="password"
                required
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Enter passcode..."
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              />
            </div>

            {authError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={authBusy}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
            >
              {authBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              Unlock Console
            </button>
          </form>

          <p className="mt-4 text-center text-[11px] text-slate-500">
            Webhook signing keys remain strictly server-side in{" "}
            <code className="font-mono">WEBHOOK_SECRET</code>.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Test Tools &amp; Reliability Console
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
              <ShieldCheck className="h-3.5 w-3.5" /> Unlocked
            </span>
          </div>
          <p className="text-sm text-slate-600">
            Test concurrency, mandatory + round-robin rules, HMAC payment
            webhooks, idempotency, and failure recovery without Postman.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadOverview}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            Refresh State
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            Lock
          </button>
        </div>
      </div>

      {/* Action Panels */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* Lead Generation & Concurrency */}
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2">
            <Zap className="h-5 w-5 text-brand-600" />
            <h2 className="text-base font-bold text-slate-900">
              Lead Generation &amp; Concurrency Tests
            </h2>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Target Service
              </label>
              <select
                value={leadService}
                onChange={(e) => setLeadService(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="RANDOM">Mixed (Service 1, 2, 3)</option>
                <option value="SERVICE_1">Service 1 only</option>
                <option value="SERVICE_2">Service 2 only</option>
                <option value="SERVICE_3">Service 3 only</option>
              </select>
            </div>
            <label className="flex cursor-pointer items-center gap-2 self-end rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={simFailEmail}
                onChange={(e) => setSimFailEmail(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-brand-600"
              />
              Simulate email notification failure
            </label>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-3">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => runGenerateLeads(1)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
            >
              {busyAction === "gen-1" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              Generate 1 Lead
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => runGenerateLeads(10)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {busyAction === "gen-10" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Zap className="h-3.5 w-3.5" />
              )}
              10 Simultaneous
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => runGenerateLeads(20)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-700 px-3 py-2.5 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
            >
              {busyAction === "gen-20" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Zap className="h-3.5 w-3.5" />
              )}
              20 Simultaneous
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            Batch runs execute with <code className="font-mono">Promise.all()</code>{" "}
            against PostgreSQL row-level locks to verify zero over-allocation and
            zero duplicate assignments.
          </p>
        </section>

        {/* Subscription & Webhook Simulation */}
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold text-slate-900">
              Subscription &amp; Payment Webhook Tests
            </h2>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">
              Target Provider for Subscription / Quota Reset
            </label>
            <select
              value={webhookProvider}
              onChange={(e) => setWebhookProvider(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {Array.from({ length: 8 }, (_, i) => (
                <option key={i} value={`PROVIDER_${i + 1}`}>
                  Provider {i + 1}
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => runWebhookAction("SUCCESS")}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {busyAction === "wh-SUCCESS" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              Simulate Successful Payment
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => runWebhookAction("FAILED")}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
            >
              {busyAction === "wh-FAILED" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <XCircle className="h-3.5 w-3.5" />
              )}
              Simulate Failed Payment
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => runWebhookAction("DUPLICATE")}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
            >
              {busyAction === "wh-DUPLICATE" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              Trigger Duplicate Webhook
            </button>

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => runWebhookAction("INVALID_SIGNATURE")}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-3 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-200 disabled:opacity-60"
            >
              {busyAction === "wh-INVALID_SIGNATURE" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5" />
              )}
              Test Invalid Signature
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            Valid webhooks are HMAC-SHA256 signed on the server using{" "}
            <code className="font-mono">WEBHOOK_SECRET</code>. Duplicate events
            are blocked by unique <code className="font-mono">idempotencyKey</code>.
          </p>
        </section>
      </div>

      {/* Last Operation Result */}
      {lastResult && (
        <section
          className={cn(
            "rounded-2xl border p-4 text-sm",
            lastResult.tone === "success" && "border-emerald-200 bg-emerald-50 text-emerald-950",
            lastResult.tone === "warning" && "border-amber-200 bg-amber-50 text-amber-950",
            lastResult.tone === "error" && "border-rose-200 bg-rose-50 text-rose-950",
            lastResult.tone === "info" && "border-brand-200 bg-brand-50 text-brand-950"
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold">{lastResult.title}</div>
            <span className="font-mono text-[11px] opacity-75">
              {formatDateTime(lastResult.timestamp)}
            </span>
          </div>
          <p className="mt-1 text-xs">{lastResult.summary}</p>
          {lastResult.raw !== undefined && (
            <details className="mt-2">
              <summary className="cursor-pointer text-[11px] font-semibold underline underline-offset-2">
                View raw JSON response
              </summary>
              <pre className="mt-2 max-h-60 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-[11px] text-slate-100">
                {JSON.stringify(lastResult.raw, null, 2)}
              </pre>
            </details>
          )}
        </section>
      )}

      {/* Provider Quotas & Active Toggles */}
      {overview && (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-bold text-slate-900">
              Provider Quotas &amp; Availability
            </h2>
            <span className="font-mono text-xs text-slate-500">
              Cycle {overview.cycleMonth}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Provider</th>
                  <th className="px-4 py-2.5">Services</th>
                  <th className="px-4 py-2.5">Used / Quota</th>
                  <th className="px-4 py-2.5">Remaining</th>
                  <th className="px-4 py-2.5">All-time Leads</th>
                  <th className="px-4 py-2.5">Subscription</th>
                  <th className="px-4 py-2.5 text-right">Status Toggle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {overview.providers.map((p) => (
                  <tr key={p.code} className="hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-4 py-3 font-semibold text-slate-900">
                      {p.name}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {p.services.join(", ")}
                    </td>
                    <td className="px-4 py-3 font-mono font-medium">
                      {p.usedQuota} / {p.monthlyQuota}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={cn(
                          "font-mono font-bold",
                          p.remainingQuota === 0
                            ? "text-rose-600"
                            : "text-emerald-700"
                        )}
                      >
                        {p.remainingQuota}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-700">
                      {p.totalLeadsReceived}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-semibold text-brand-700">
                        {p.subscriptionStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        disabled={busyAction === `toggle-${p.code}`}
                        onClick={() => handleToggleProvider(p.code, !p.isActive)}
                        className={cn(
                          "rounded-md px-2.5 py-1 text-[11px] font-semibold transition",
                          p.isActive
                            ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                            : "bg-slate-200 text-slate-700 hover:bg-slate-300"
                        )}
                      >
                        {p.isActive ? "Active · Deactivate" : "Inactive · Activate"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Pending Allocations & Failed Notifications */}
      {overview && (
        <div className="grid gap-5 lg:grid-cols-2">
          {/* Pending Leads */}
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                <h2 className="text-sm font-bold text-slate-900">
                  Pending Lead Allocations ({overview.pendingLeads.length})
                </h2>
              </div>
              <button
                type="button"
                disabled={busyAction !== null || overview.pendingLeads.length === 0}
                onClick={handleRetryPendingLeads}
                className="inline-flex items-center gap-1 rounded-md bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700 disabled:opacity-40"
              >
                <RotateCcw className="h-3 w-3" />
                Retry All
              </button>
            </div>
            {overview.pendingLeads.length === 0 ? (
              <p className="px-5 py-6 text-xs text-slate-500">
                No pending lead allocations. All submitted leads were distributed cleanly.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {overview.pendingLeads.map((l) => (
                  <li key={l.id} className="space-y-1 px-5 py-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900">
                        {l.customerName} · {l.serviceName}
                      </span>
                      <span className="font-mono text-[10px] text-slate-500">
                        attempts: {l.allocationAttempts}
                      </span>
                    </div>
                    <p className="text-amber-800">{l.pendingReason}</p>
                    <p className="font-mono text-[10px] text-slate-400">
                      {l.mobile} · {l.city} · {formatDateTime(l.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Failed Notifications */}
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <XCircle className="h-4 w-4 text-rose-600" />
                <h2 className="text-sm font-bold text-slate-900">
                  Failed Notifications ({overview.failedNotifications.length})
                </h2>
              </div>
              <button
                type="button"
                disabled={
                  busyAction !== null || overview.failedNotifications.length === 0
                }
                onClick={handleRetryNotifications}
                className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700 disabled:opacity-40"
              >
                <RotateCcw className="h-3 w-3" />
                Retry All
              </button>
            </div>
            {overview.failedNotifications.length === 0 ? (
              <p className="px-5 py-6 text-xs text-slate-500">
                No failed email notifications waiting for retry.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {overview.failedNotifications.map((n) => (
                  <li key={n.id} className="space-y-1 px-5 py-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900">
                        {n.providerName} · {n.serviceName}
                      </span>
                      <span className="font-mono text-[10px] text-rose-700">
                        {n.status} (attempts: {n.attempts})
                      </span>
                    </div>
                    <p className="text-slate-600">{n.lastError ?? "Pending delivery"}</p>
                    <p className="font-mono text-[10px] text-slate-400">
                      To: {n.recipient} · Lead: {n.customerName}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* Payment History & Webhook Audit Log */}
      {overview && (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-bold text-slate-900">
              Webhook Event History Log ({overview.paymentEvents.length})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Event ID</th>
                  <th className="px-4 py-2.5">Type / Order</th>
                  <th className="px-4 py-2.5">Sig Valid</th>
                  <th className="px-4 py-2.5">Details</th>
                  <th className="px-4 py-2.5 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {overview.paymentEvents.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-6 text-center text-slate-500"
                    >
                      No webhook events recorded yet. Run one of the payment simulations above.
                    </td>
                  </tr>
                ) : (
                  overview.paymentEvents.map((e) => (
                    <tr key={e.id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <span
                          className={cn(
                            "rounded px-2 py-0.5 text-[10px] font-bold uppercase",
                            e.processingStatus === "PROCESSED" &&
                              "bg-emerald-100 text-emerald-800",
                            e.processingStatus === "DUPLICATE" &&
                              "bg-amber-100 text-amber-800",
                            e.processingStatus === "REJECTED_SIGNATURE" &&
                              "bg-rose-100 text-rose-800",
                            e.processingStatus === "FAILED_PAYMENT" &&
                              "bg-rose-50 text-rose-700",
                            (e.processingStatus === "IGNORED" ||
                              e.processingStatus === "ERROR") &&
                              "bg-slate-200 text-slate-700"
                          )}
                        >
                          {e.processingStatus}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-slate-700">
                        {e.eventId ?? "—"}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-mono text-[11px] text-slate-800">
                          {e.eventType}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {e.providerName ?? "Unknown"}{" "}
                          {e.orderReference ? `· ${e.orderReference}` : ""}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        {e.signatureValid ? (
                          <span className="font-semibold text-emerald-700">Yes</span>
                        ) : (
                          <span className="font-semibold text-rose-600">No</span>
                        )}
                      </td>
                      <td className="max-w-xs px-4 py-2.5 text-slate-600">
                        {e.message}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-[10px] text-slate-500">
                        {formatDateTime(e.processedAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {overview.recentPayments.length > 0 && (
            <div className="border-t border-slate-200 bg-slate-50/50 px-5 py-3">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Recent Payments
              </div>
              <div className="flex flex-wrap gap-2">
                {overview.recentPayments.slice(0, 6).map((pay) => (
                  <div
                    key={pay.id}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]"
                  >
                    <span className="font-semibold text-slate-800">
                      {pay.providerName}
                    </span>{" "}
                    · {formatINR(pay.amountInPaise)} ·{" "}
                    <span
                      className={cn(
                        "font-semibold",
                        pay.status === "SUCCEEDED" && "text-emerald-700",
                        pay.status === "FAILED" && "text-rose-600",
                        pay.status === "PENDING" && "text-amber-700"
                      )}
                    >
                      {pay.status}
                    </span>{" "}
                    {pay.quotaResetApplied && (
                      <span className="text-[10px] text-slate-500">
                        (quota reset)
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
