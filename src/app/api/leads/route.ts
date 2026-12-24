import { NextRequest, NextResponse } from "next/server";
import { createLeadSchema } from "@/lib/validation";
import { createAndDistributeLead } from "@/lib/lead-service";
import { isTestToolsAuthorizedRequest } from "@/lib/test-auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, message: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsed = createLeadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        code: "VALIDATION_ERROR",
        message: parsed.error.issues[0]?.message ?? "Please check your enquiry details.",
        fieldErrors: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  // Only allow explicit simulateNotificationFailure override from authorized test-tools callers
  const canSimulate =
    parsed.data.simulateNotificationFailure && (await isTestToolsAuthorizedRequest(req));

  const result = await createAndDistributeLead({
    ...parsed.data,
    simulateNotificationFailure: canSimulate ? true : undefined,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        code: result.code,
        message: result.message,
      },
      { status: result.httpStatus }
    );
  }

  return NextResponse.json(result, { status: 201 });
}
