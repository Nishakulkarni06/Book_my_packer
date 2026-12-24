import Link from "next/link";
import {
  ArrowRight,
  Database,
  Lock,
  Radio,
  RefreshCw,
  ShieldCheck,
  Send,
  LayoutDashboard,
} from "lucide-react";

const ALLOCATION_MATRIX = [
  {
    service: "Service 1",
    mandatory: "Provider 1",
    rotating: "Providers 2, 3, 4 (pick 2)",
    note: "Persistent round-robin rotation across the 3 rotating providers.",
  },
  {
    service: "Service 2",
    mandatory: "Provider 5",
    rotating: "Providers 6, 7, 8 (pick 2)",
    note: "Persistent round-robin rotation across the 3 rotating providers.",
  },
  {
    service: "Service 3",
    mandatory: "Providers 1 & 4",
    rotating: "Providers 2, 3, 5, 6, 7, 8 (pick 1)",
    note: "Persistent round-robin rotation across the 6 rotating providers.",
  },
];

const HIGHLIGHTS = [
  {
    icon: Database,
    title: "PostgreSQL ACID Guarantees",
    description:
      "Unique constraints block duplicate (mobile, service) enquiries, duplicate assignments, and duplicate webhook events at the database level.",
  },
  {
    icon: Lock,
    title: "Deadlock-Free Concurrency",
    description:
      "Row-level FOR UPDATE locks serialize rotation cursors per service and lock providers in ascending code order so 20+ simultaneous requests stay consistent.",
  },
  {
    icon: Radio,
    title: "Zero-Refresh Live Dashboards",
    description:
      "Server-Sent Events stream instant updates backed by a PostgreSQL event ledger so all open provider dashboard tabs update automatically.",
  },
  {
    icon: ShieldCheck,
    title: "HMAC Webhook Security",
    description:
      "Constant-time SHA-256 signature validation, idempotency keys, and atomic quota resets guarantee subscriptions activate safely once per payment.",
  },
  {
    icon: RefreshCw,
    title: "Failure Recovery",
    description:
      "Email notification failures never roll back saved leads or assignments. Pending allocations and failed notifications can be retried idempotently.",
  },
];

export default function HomePage() {
  return (
    <div className="space-y-10">
      {/* Hero */}
      <section className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm sm:p-10">
        <div className="max-w-3xl space-y-5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700 ring-1 ring-inset ring-brand-200">
            PostgreSQL · Next.js App Router · Prisma
          </span>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Automated Lead Generation &amp; Fair Provider Distribution
          </h1>
          <p className="text-base leading-relaxed text-slate-600">
            Prowider captures customer service enquiries, prevents duplicate
            submissions at the database level, allocates every lead to exactly
            three eligible providers using mandatory + persistent round-robin
            rules, enforces monthly quotas of 10 leads per provider, and streams
            real-time updates to connected dashboards.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Link
              href="/request-service"
              className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
            >
              <Send className="h-4 w-4" />
              Submit Customer Enquiry
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <LayoutDashboard className="h-4 w-4" />
              Open Live Dashboard
            </Link>
            <Link
              href="/test-tools"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <ShieldCheck className="h-4 w-4" />
              Test Tools
            </Link>
          </div>
        </div>
      </section>

      {/* Allocation Matrix */}
      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Configured Allocation Rules (3 Providers per Lead)
          </h2>
          <p className="text-sm text-slate-600">
            Rules and rotation cursors are persisted in PostgreSQL (`allocation_rules`) and survive application restarts.
          </p>
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Service</th>
                  <th className="px-5 py-3.5">Mandatory Provider(s)</th>
                  <th className="px-5 py-3.5">Rotating Pool</th>
                  <th className="px-5 py-3.5">Rule Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {ALLOCATION_MATRIX.map((row) => (
                  <tr key={row.service} className="hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-5 py-4 font-semibold text-slate-900">
                      {row.service}
                    </td>
                    <td className="px-5 py-4">
                      <span className="inline-flex rounded-md bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 ring-1 ring-inset ring-amber-200">
                        {row.mandatory}
                      </span>
                    </td>
                    <td className="px-5 py-4">
                      <span className="inline-flex rounded-md bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700 ring-1 ring-inset ring-brand-200">
                        {row.rotating}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-slate-600">{row.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Architecture Highlights */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {HIGHLIGHTS.map(({ icon: Icon, title, description }) => (
          <div
            key={title}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-brand-600">
              <Icon className="h-5 w-5" />
            </div>
            <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              {description}
            </p>
          </div>
        ))}
      </section>
    </div>
  );
}
