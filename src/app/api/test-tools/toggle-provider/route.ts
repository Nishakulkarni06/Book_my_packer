import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isTestToolsAuthorizedRequest } from "@/lib/test-auth";
import { toggleProviderSchema } from "@/lib/validation";
import { publishEvent } from "@/lib/events";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!(await isTestToolsAuthorizedRequest(req))) {
    return NextResponse.json(
      { ok: false, message: "Unauthorized. Unlock Test Tools first." },
      { status: 401 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, message: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsed = toggleProviderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid payload." },
      { status: 400 }
    );
  }

  const updated = await prisma.provider.update({
    where: { code: parsed.data.providerCode },
    data: { isActive: parsed.data.isActive },
  });

  await publishEvent("PROVIDER_UPDATED", {
    providerCode: updated.code,
    isActive: updated.isActive,
  });

  return NextResponse.json({
    ok: true,
    provider: {
      code: updated.code,
      name: updated.name,
      isActive: updated.isActive,
    },
    message: `${updated.name} is now ${updated.isActive ? "ACTIVE" : "INACTIVE"}.`,
  });
}
