import { ProviderDashboardClient } from "@/components/ProviderDashboardClient";

export const metadata = {
  title: "Provider Dashboard — Prowider",
  description:
    "Live common dashboard displaying all eight providers, quotas, and real-time distributed leads.",
};

export default function DashboardPage() {
  return <ProviderDashboardClient />;
}
