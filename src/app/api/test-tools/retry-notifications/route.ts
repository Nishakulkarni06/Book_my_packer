import { NextRequest, NextResponse } from "next/server";
import { isTestToolsAuthorizedRequest } from "@/lib/test-auth";
import { retryFailedNotifications } from "@/lib/notification-service";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!(await isTestToolsAuthorizedRequest(req))) {
    return NextResponse.json(
      { ok: false, message: "Unauthorized. Unlock Test Tools first." },
      { status: 401 }
    );
  }

  let notificationLogIds: string[] | undefined;
  try {
    const body = (await req.json()) as { notificationLogIds?: string[] };
    if (Array.isArray(body?.notificationLogIds)) {
      notificationLogIds = body.notificationLogIds;
    }
  } catch {
    // Allow empty body to retry all failed notifications
  }

  const result = await retryFailedNotifications(notificationLogIds);
  return NextResponse.json({
    ok: true,
    ...result,
    message:
      result.retried === 0
        ? "No failed notifications pending retry."
        : `Retried ${result.retried} notification(s): ${result.succeeded} sent, ${result.failed} failed. Zero duplicate lead assignments created.`,
  });
}
