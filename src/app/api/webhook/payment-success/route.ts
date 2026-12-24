import { NextRequest, NextResponse } from "next/server";
import { processPaymentWebhook } from "@/lib/webhook-service";

export const dynamic = "force-dynamic";

/**
 * POST /api/webhook/payment-success
 * Verifies HMAC-SHA256 webhook signature over the raw request body,
 * enforces idempotent single-processing via PostgreSQL unique constraint,
 * handles payment failures, and logs every event for audit history.
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const result = await processPaymentWebhook(rawBody, req.headers);
  return NextResponse.json(result.body, { status: result.httpStatus });
}
