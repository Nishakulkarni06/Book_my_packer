"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Send,
  LayoutDashboard,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface ServiceOption {
  code: "SERVICE_1" | "SERVICE_2" | "SERVICE_3";
  label: string;
  subtitle: string;
}

const SERVICE_OPTIONS: ServiceOption[] = [
  {
    code: "SERVICE_1",
    label: "Service 1",
    subtitle: "Home relocation & local shifting (P1 mandatory + 2 of P2, P3, P4)",
  },
  {
    code: "SERVICE_2",
    label: "Service 2",
    subtitle: "Commercial & office moving (P5 mandatory + 2 of P6, P7, P8)",
  },
  {
    code: "SERVICE_3",
    label: "Service 3",
    subtitle: "Intercity vehicle & warehousing (P1 & P4 mandatory + 1 of P2, P3, P5–P8)",
  },
];

interface SubmissionSuccess {
  ok: true;
  lead: {
    id: string;
    customerName: string;
    mobile: string;
    city: string;
    serviceName: string;
    status: "DISTRIBUTED" | "PENDING_ALLOCATION";
    pendingReason: string | null;
  };
  assignments: Array<{
    providerCode: string;
    providerName: string;
    assignmentType: "MANDATORY" | "ROTATION";
    notificationStatus: "PENDING" | "SENT" | "FAILED";
  }>;
}

interface SubmissionError {
  ok: false;
  code?: string;
  message: string;
  fieldErrors?: Record<string, string[] | undefined>;
}

export function EnquiryForm() {
  const [customerName, setCustomerName] = useState("");
  const [mobile, setMobile] = useState("");
  const [city, setCity] = useState("");
  const [serviceCode, setServiceCode] = useState<string>("");
  const [description, setDescription] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<SubmissionSuccess | null>(null);
  const [error, setError] = useState<SubmissionError | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSuccess(null);
    setError(null);

    if (!serviceCode) {
      setError({
        ok: false,
        code: "VALIDATION_ERROR",
        message: "Please select a service (Service 1, Service 2, or Service 3).",
        fieldErrors: { serviceCode: ["Select one service type before submitting."] },
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName,
          mobile,
          city,
          serviceCode,
          description,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError({
          ok: false,
          code: data.code,
          message: data.message ?? "Unable to submit enquiry.",
          fieldErrors: data.fieldErrors,
        });
        return;
      }

      setSuccess(data as SubmissionSuccess);
      setCustomerName("");
      setCity("");
      setDescription("");
      setServiceCode("");
      // Keep mobile? Clearing encourages clean next submission; user can re-type to test duplicates.
      setMobile("");
    } catch {
      setError({
        ok: false,
        message: "Network error while submitting enquiry. Please try again.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSubmit}
        noValidate
        className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8"
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label
              htmlFor="customerName"
              className="mb-1.5 block text-sm font-medium text-slate-800"
            >
              Customer Name <span className="text-rose-600">*</span>
            </label>
            <input
              id="customerName"
              type="text"
              required
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="e.g. Rahul Deshmukh"
              className={cn(
                "w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20",
                error?.fieldErrors?.customerName && "border-rose-400"
              )}
            />
            {error?.fieldErrors?.customerName?.[0] && (
              <p className="mt-1 text-xs text-rose-600">
                {error.fieldErrors.customerName[0]}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="mobile"
              className="mb-1.5 block text-sm font-medium text-slate-800"
            >
              Mobile Number <span className="text-rose-600">*</span>
            </label>
            <input
              id="mobile"
              type="tel"
              required
              inputMode="numeric"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              placeholder="e.g. 9999999999"
              className={cn(
                "w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm font-mono text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20",
                error?.fieldErrors?.mobile && "border-rose-400"
              )}
            />
            {error?.fieldErrors?.mobile?.[0] ? (
              <p className="mt-1 text-xs text-rose-600">
                {error.fieldErrors.mobile[0]}
              </p>
            ) : (
              <p className="mt-1 text-xs text-slate-500">
                Same mobile allowed for different services, blocked for the same service.
              </p>
            )}
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label
              htmlFor="city"
              className="mb-1.5 block text-sm font-medium text-slate-800"
            >
              City <span className="text-rose-600">*</span>
            </label>
            <input
              id="city"
              type="text"
              required
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="e.g. Bengaluru"
              className={cn(
                "w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20",
                error?.fieldErrors?.city && "border-rose-400"
              )}
            />
            {error?.fieldErrors?.city?.[0] && (
              <p className="mt-1 text-xs text-rose-600">
                {error.fieldErrors.city[0]}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="serviceCode"
              className="mb-1.5 block text-sm font-medium text-slate-800"
            >
              Service Type <span className="text-rose-600">*</span>
            </label>
            <select
              id="serviceCode"
              required
              value={serviceCode}
              onChange={(e) => setServiceCode(e.target.value)}
              className={cn(
                "w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20",
                !serviceCode && "text-slate-500",
                error?.fieldErrors?.serviceCode && "border-rose-400"
              )}
            >
              <option value="">Select a service...</option>
              {SERVICE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>
            {error?.fieldErrors?.serviceCode?.[0] && (
              <p className="mt-1 text-xs text-rose-600">
                {error.fieldErrors.serviceCode[0]}
              </p>
            )}
          </div>
        </div>

        {serviceCode && (
          <div className="rounded-lg border border-brand-100 bg-brand-50/60 px-3.5 py-2.5 text-xs text-brand-800">
            <span className="font-semibold">Distribution Rule: </span>
            {SERVICE_OPTIONS.find((s) => s.code === serviceCode)?.subtitle}
          </div>
        )}

        <div>
          <label
            htmlFor="description"
            className="mb-1.5 block text-sm font-medium text-slate-800"
          >
            Description of Requirement <span className="text-rose-600">*</span>
          </label>
          <textarea
            id="description"
            rows={4}
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe items, shifting distance, preferred date, or special requirements..."
            className={cn(
              "w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20",
              error?.fieldErrors?.description && "border-rose-400"
            )}
          />
          {error?.fieldErrors?.description?.[0] && (
            <p className="mt-1 text-xs text-rose-600">
              {error.fieldErrors.description[0]}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-xs text-slate-500">
            Enquiries are saved atomically in PostgreSQL and streamed live to provider dashboards.
          </p>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Submitting &amp; Distributing...
              </>
            ) : (
              <>
                <Send className="h-4 w-4" />
                Submit Enquiry
              </>
            )}
          </button>
        </div>
      </form>

      {/* Error Alert */}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
            <div className="space-y-1">
              <div className="font-semibold">
                {error.code === "DUPLICATE_LEAD"
                  ? "Duplicate Enquiry Blocked"
                  : "Could Not Submit Enquiry"}
              </div>
              <p>{error.message}</p>
              {error.code === "DUPLICATE_LEAD" && (
                <p className="text-xs text-rose-700">
                  Enforced by PostgreSQL unique constraint{" "}
                  <code className="font-mono">unique_mobile_service</code>. You may
                  still submit using the same mobile number for a different service.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Success Result */}
      {success && (
        <div
          className={cn(
            "rounded-xl border p-5 text-sm",
            success.lead.status === "DISTRIBUTED"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-amber-200 bg-amber-50 text-amber-900"
          )}
        >
          <div className="flex items-start gap-3">
            {success.lead.status === "DISTRIBUTED" ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            ) : (
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            )}
            <div className="w-full space-y-3">
              <div>
                <div className="font-semibold">
                  {success.lead.status === "DISTRIBUTED"
                    ? "Enquiry Submitted & Distributed to 3 Providers"
                    : "Enquiry Saved — Marked Pending Allocation"}
                </div>
                <p className="mt-0.5 text-xs opacity-85">
                  Lead ID: <code className="font-mono">{success.lead.id}</code> ·{" "}
                  {success.lead.serviceName} · {success.lead.mobile} ({success.lead.city})
                </p>
              </div>

              {success.lead.status === "PENDING_ALLOCATION" &&
                success.lead.pendingReason && (
                  <p className="rounded-lg border border-amber-300 bg-white/70 px-3 py-2 text-xs text-amber-900">
                    <strong>Reason recorded:</strong> {success.lead.pendingReason}
                  </p>
                )}

              {success.assignments.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {success.assignments.map((a) => (
                    <span
                      key={a.providerCode}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-800"
                    >
                      <span className="font-semibold">{a.providerName}</span>
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 text-[10px] font-semibold",
                          a.assignmentType === "MANDATORY"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-brand-100 text-brand-700"
                        )}
                      >
                        {a.assignmentType === "MANDATORY" ? "Mandatory" : "Rotation"}
                      </span>
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 text-[10px] font-semibold",
                          a.notificationStatus === "SENT"
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-rose-100 text-rose-700"
                        )}
                      >
                        Email: {a.notificationStatus}
                      </span>
                    </span>
                  ))}
                </div>
              )}

              <Link
                href="/dashboard"
                className="inline-flex items-center gap-1.5 text-xs font-semibold underline underline-offset-2"
              >
                <LayoutDashboard className="h-3.5 w-3.5" />
                View live updates on Provider Dashboard
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
