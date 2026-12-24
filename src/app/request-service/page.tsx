import { EnquiryForm } from "@/components/EnquiryForm";

export const metadata = {
  title: "Request Service — Prowider",
  description: "Submit a customer service enquiry for automatic provider distribution.",
};

export default function RequestServicePage() {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Request a Service
        </h1>
        <p className="text-sm text-slate-600">
          Submit your requirement below. Prowider validates your enquiry,
          prevents duplicate submissions for the same service, and automatically
          delivers it to three eligible providers.
        </p>
      </div>

      <EnquiryForm />
    </div>
  );
}
