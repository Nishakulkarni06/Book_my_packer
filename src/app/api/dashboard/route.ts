import { NextRequest, NextResponse } from "next/server";
import { LeadStatus, NotificationStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { currentCycleMonth } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const search = (sp.get("search") ?? "").trim();
    const serviceCode = (sp.get("service") ?? "ALL").trim().toUpperCase();
    const page = Math.max(1, Number.parseInt(sp.get("page") ?? "1", 10) || 1);
    const pageSize = Math.min(25, Math.max(1, Number.parseInt(sp.get("pageSize") ?? "5", 10) || 5));

    const cycleMonth = currentCycleMonth();

    const [providers, services, totalLeadsCount, pendingLeadsCount, failedNotifCount] =
      await Promise.all([
        prisma.provider.findMany({
          orderBy: { code: "asc" },
          include: {
            providerServices: {
              include: { service: true },
              orderBy: { service: { code: "asc" } },
            },
            _count: {
              select: { assignments: true },
            },
          },
        }),
        prisma.service.findMany({
          orderBy: { code: "asc" },
          include: { allocationRule: true },
        }),
        prisma.lead.count(),
        prisma.lead.count({ where: { status: LeadStatus.PENDING_ALLOCATION } }),
        prisma.notificationLog.count({ where: { status: NotificationStatus.FAILED } }),
      ]);

    const providerData = await Promise.all(
      providers.map(async (provider) => {
        const assignmentWhere: Prisma.LeadAssignmentWhereInput = {
          providerId: provider.id,
        };

        const leadWhere: Prisma.LeadWhereInput = {};
        if (serviceCode !== "ALL") {
          leadWhere.service = { code: serviceCode };
        }
        if (search.length > 0) {
          leadWhere.OR = [
            { customerName: { contains: search, mode: "insensitive" } },
            { mobile: { contains: search, mode: "insensitive" } },
            { city: { contains: search, mode: "insensitive" } },
            { description: { contains: search, mode: "insensitive" } },
          ];
        }
        if (Object.keys(leadWhere).length > 0) {
          assignmentWhere.lead = leadWhere;
        }

        const [filteredTotal, assignments] = await Promise.all([
          prisma.leadAssignment.count({ where: assignmentWhere }),
          prisma.leadAssignment.findMany({
            where: assignmentWhere,
            orderBy: { assignedAt: "desc" },
            skip: (page - 1) * pageSize,
            take: pageSize,
            include: {
              lead: { include: { service: true } },
              notification: true,
            },
          }),
        ]);

        const effectiveUsedQuota =
          provider.quotaCycleMonth === cycleMonth ? provider.usedQuota : 0;
        const remainingQuota = Math.max(0, provider.monthlyQuota - effectiveUsedQuota);

        return {
          id: provider.id,
          code: provider.code,
          name: provider.name,
          email: provider.email,
          isActive: provider.isActive,
          subscriptionStatus: provider.subscriptionStatus,
          servicesOffered: provider.providerServices.map((ps) => ({
            code: ps.service.code,
            name: ps.service.name,
          })),
          monthlyQuota: provider.monthlyQuota,
          usedQuota: effectiveUsedQuota,
          remainingQuota,
          totalLeadsReceived: provider._count.assignments,
          quotaCycleMonth: cycleMonth,
          quotaResetAt: provider.quotaResetAt.toISOString(),
          leadsPagination: {
            page,
            pageSize,
            totalItems: filteredTotal,
            totalPages: Math.max(1, Math.ceil(filteredTotal / pageSize)),
          },
          leads: assignments.map((a) => ({
            assignmentId: a.id,
            leadId: a.lead.id,
            customerName: a.lead.customerName,
            mobile: a.lead.mobile,
            city: a.lead.city,
            serviceCode: a.lead.service.code,
            serviceName: a.lead.service.name,
            description: a.lead.description,
            assignmentType: a.assignmentType,
            receivedAt: a.assignedAt.toISOString(),
            notificationStatus: a.notification?.status ?? NotificationStatus.PENDING,
            notificationError: a.notification?.lastError ?? null,
          })),
        };
      })
    );

    return NextResponse.json({
      ok: true,
      updatedAt: new Date().toISOString(),
      cycleMonth,
      summary: {
        totalLeads: totalLeadsCount,
        pendingAllocations: pendingLeadsCount,
        failedNotifications: failedNotifCount,
        activeProviders: providers.filter((p) => p.isActive).length,
        totalProviders: providers.length,
        totalRemainingQuota: providerData.reduce((acc, p) => acc + p.remainingQuota, 0),
        totalCapacity: providerData.reduce((acc, p) => acc + p.monthlyQuota, 0),
      },
      services: services.map((s) => ({
        code: s.code,
        name: s.name,
        mandatoryProviderCodes: s.allocationRule?.mandatoryProviderCodes ?? [],
        rotatingProviderCodes: s.allocationRule?.rotatingProviderCodes ?? [],
        rotationCursor: s.allocationRule?.rotationCursor ?? 0,
      })),
      providers: providerData,
    });
  } catch (err) {
    console.error("GET /api/dashboard failed:", err);
    return NextResponse.json(
      { ok: false, message: "Failed to fetch dashboard data." },
      { status: 500 }
    );
  }
}
