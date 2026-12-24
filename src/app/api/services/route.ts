import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const services = await prisma.service.findMany({
      orderBy: { code: "asc" },
      include: { allocationRule: true },
    });

    return NextResponse.json({
      ok: true,
      services: services.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        description: s.description,
        mandatoryProviderCodes: s.allocationRule?.mandatoryProviderCodes ?? [],
        rotatingProviderCodes: s.allocationRule?.rotatingProviderCodes ?? [],
        requiredTotal: s.allocationRule?.requiredTotal ?? 3,
      })),
    });
  } catch (err) {
    console.error("GET /api/services failed:", err);
    return NextResponse.json(
      { ok: false, message: "Failed to load services." },
      { status: 500 }
    );
  }
}
