import { NextRequest, NextResponse } from "next/server";
import { LeadStatus, NotificationStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isTestToolsAuthorizedRequest } from "@/lib/test-auth";
import { currentCycleMonth } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!(await isTestToolsAuthorizedRequest(req))) {
    return NextResponse.json(
      { ok: false, message: "Unauthorized. Unlock Test Tools first." },
      { status: 401 }
    );
  }

  const cycleMonth = currentCycleMonth();

  const [
    providers,
    rules,
    pendingLeads,
    failedNotifications,
    recentPayments,
    paymentEvents,
    totalLeads,
    distributedLeads,
  ] = await Promise.all([
    prisma.provider.findMany({
      orderBy: { code: "asc" },
      include: {
        providerServices: {
          include: { service: true },
          orderBy: { service: { code: "asc" } },
        },
        _count: { select: { assignments: true } },
      },
    }),
    prisma.allocationRule.findMany({
      include: { service: true },
      orderBy: { service: { code: "asc" } },
    }),
    prisma.lead.findMany({
      where: { status: LeadStatus.PENDING_ALLOCATION },
      include: { service: true },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    prisma.notificationLog.findMany({
      where: { status: { in: [NotificationStatus.FAILED, NotificationStatus.PENDING] } },
      include: {
        assignment: {
          include: {
            provider: true,
            lead: { include: { service: true } },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
      take: 30,
    }),
    prisma.payment.findMany({
      include: { provider: true, subscription: true },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    prisma.paymentEvent.findMany({
      include: { payment: { include: { provider: true } } },
      orderBy: { processedAt: "desc" },
      take: 30,
    }),
    prisma.lead.count(),
    prisma.lead.count({ where: { status: LeadStatus.DISTRIBUTED } }),
  ]);

  return NextResponse.json({
    ok: true,
    updatedAt: new Date().toISOString(),
    cycleMonth,
    stats: {
      totalLeads,
      distributedLeads,
      pendingLeads: pendingLeads.length,
      failedNotifications: failedNotifications.length,
    },
    providers: providers.map((p) => {
      const usedQuota = p.quotaCycleMonth === cycleMonth ? p.usedQuota : 0;
      return {
        code: p.code,
        name: p.name,
        email: p.email,
        isActive: p.isActive,
        subscriptionStatus: p.subscriptionStatus,
        monthlyQuota: p.monthlyQuota,
        usedQuota,
        remainingQuota: Math.max(0, p.monthlyQuota - usedQuota),
        totalLeadsReceived: p._count.assignments,
        services: p.providerServices.map((ps) => ps.service.name),
      };
    }),
    allocationRules: rules.map((r) => ({
      serviceCode: r.service.code,
      serviceName: r.service.name,
      requiredTotal: r.requiredTotal,
      mandatoryProviderCodes: r.mandatoryProviderCodes,
      rotatingProviderCodes: r.rotatingProviderCodes,
      rotationCursor: r.rotationCursor,
      nextUpCode:
        r.rotatingProviderCodes.length > 0
          ? r.rotatingProviderCodes[r.rotationCursor % r.rotatingProviderCodes.length]
          : null,
      lastAllocatedAt: r.lastAllocatedAt?.toISOString() ?? null,
    })),
    pendingLeads: pendingLeads.map((l) => ({
      id: l.id,
      customerName: l.customerName,
      mobile: l.mobile,
      city: l.city,
      serviceCode: l.service.code,
      serviceName: l.service.name,
      pendingReason: l.pendingReason,
      allocationAttempts: l.allocationAttempts,
      createdAt: l.createdAt.toISOString(),
    })),
    failedNotifications: failedNotifications.map((n) => ({
      id: n.id,
      leadId: n.assignment.leadId,
      customerName: n.assignment.lead.customerName,
      serviceName: n.assignment.lead.service.name,
      providerName: n.assignment.provider.name,
      recipient: n.recipient,
      status: n.status,
      attempts: n.attempts,
      lastError: n.lastError,
      lastAttemptAt: n.lastAttemptAt?.toISOString() ?? null,
    })),
    recentPayments: recentPayments.map((pay) => ({
      id: pay.id,
      orderReference: pay.orderReference,
      providerCode: pay.provider.code,
      providerName: pay.provider.name,
      amountInPaise: pay.amountInPaise,
      status: pay.status,
      subscriptionStatus: pay.subscription.status,
      quotaResetApplied: pay.quotaResetApplied,
      failureReason: pay.failureReason,
      createdAt: pay.createdAt.toISOString(),
      paidAt: pay.paidAt?.toISOString() ?? null,
    })),
    paymentEvents: paymentEvents.map((e) => ({
      id: e.id,
      eventId: e.eventId,
      eventType: e.eventType,
      providerName: e.payment?.provider.name ?? null,
      orderReference: e.payment?.orderReference ?? null,
      signatureValid: e.signatureValid,
      processingStatus: e.processingStatus,
      message: e.message,
      processedAt: e.processedAt.toISOString(),
    })),
  });
}
