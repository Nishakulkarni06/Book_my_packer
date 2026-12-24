import { isTestToolsAuthorizedServer } from "@/lib/test-auth";
import { TestToolsClient } from "@/components/TestToolsClient";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Test Tools — Prowider",
  description:
    "Protected testing and operations console for concurrency stress tests, payment webhook simulation, and retry queues.",
};

export default async function TestToolsPage() {
  const initialAuthorized = await isTestToolsAuthorizedServer();
  return <TestToolsClient initialAuthorized={initialAuthorized} />;
}
