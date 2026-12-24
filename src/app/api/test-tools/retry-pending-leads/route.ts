import { NextRequest, NextResponse } from "next/server";
import { isTestToolsAuthorizedRequest } from "@/lib/test-auth";
import { retryPendingLeadAllocations } from "@/lib/lead-service";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!(await isTestToolsAuthorizedRequest(req))) {
    return NextResponse.json(
      { ok: false, message: "Unauthorized. Unlock Test Tools first." },
      { status: 401 }
    );
  }

  let leadIds: string[] | undefined;
  try {
    const body = (await req.json()) as { leadIds?: string[] };
    if (Array.isArray(body?.leadIds)) {
      leadIds = body.leadIds;
    }
  } catch {
    // Allow empty body to retry all pending leads
  }

  const result = await retryPendingLeadAllocations(leadIds);
  return NextResponse.json({
    ok: true,
    ...result,
    message:
      result.attempted === 0
        ? "No pending lead allocations waiting for retry."
        : `Processed ${result.attempted} pending lead(s): ${result.distributed} distributed, ${result.stillPending} still pending.`,
  });
}
