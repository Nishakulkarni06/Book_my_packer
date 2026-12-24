import { AssignmentType, LeadStatus, NotificationStatus, Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import {
  selectProvidersForLead,
  type ProviderCandidate,
} from "./allocation-engine";
import { publishEvent } from "./events";
import {
  dispatchNotificationsForLead,
  type NotificationDispatchResult,
} from "./notification-service";
import { currentCycleMonth, isPrismaUniqueViolation } from "./utils";
import type { CreateLeadInput } from "./validation";

interface LockedRuleRow {
  id: string;
  serviceId: string;
  requiredTotal: number;
  mandatoryProviderCodes: string[];
  rotatingProviderCodes: string[];
  rotationCursor: number;
}

interface LockedProviderRow {
  id: string;
  code: string;
  name: string;
  email: string;
  isActive: boolean;
  monthlyQuota: number;
  usedQuota: number;
  quotaCycleMonth: string;
}

export interface LeadCreationResult {
  ok: true;
  lead: {
    id: string;
    customerName: string;
    mobile: string;
    city: string;
    serviceCode: string;
    serviceName: string;
    description: string;
    status: LeadStatus;
    pendingReason: string | null;
    allocatedAt: string | null;
    createdAt: string;
  };
  assignments: Array<{
    providerCode: string;
    providerName: string;
    assignmentType: AssignmentType;
    notificationStatus: NotificationStatus;
  }>;
  notifications: NotificationDispatchResult[];
}

export type LeadCreationFailure = {
  ok: false;
  code: "DUPLICATE_LEAD" | "SERVICE_NOT_FOUND" | "RULE_NOT_FOUND" | "INTERNAL_ERROR";
  message: string;
  httpStatus: number;
};

async function withDeadlockRetry<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      attempt++;
      const code =
        err instanceof Prisma.PrismaClientKnownRequestError
          ? err.code
          : (err as { code?: string })?.code;
      const isRetryable = code === "P2034" || code === "40001" || code === "40P01";
      if (isRetryable && attempt <= maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, 25 * attempt));
        continue;
      }
      throw err;
    }
  }
}

async function lockRuleAndProviders(
  tx: Prisma.TransactionClient,
  serviceId: string,
  cycleMonth: string
): Promise<{
  rule: LockedRuleRow;
  providersByCode: Map<string, ProviderCandidate>;
}> {
  // 1. Serialize rotation per service via row-level lock on allocation_rules
  const ruleRows = await tx.$queryRaw<LockedRuleRow[]>`
    SELECT id, "serviceId", "requiredTotal", "mandatoryProviderCodes", "rotatingProviderCodes", "rotationCursor"
    FROM "allocation_rules"
    WHERE "serviceId" = ${serviceId}
    FOR UPDATE
  `;

  const rule = ruleRows[0];
  if (!rule) {
    throw new Error("RULE_NOT_FOUND");
  }

  // 2. Collect all candidate provider codes and lock in strictly ascending code order
  //    to mathematically prevent deadlocks across overlapping services (Service 1/2/3).
  const candidateCodes = Array.from(
    new Set([...rule.mandatoryProviderCodes, ...rule.rotatingProviderCodes])
  ).sort();

  const lockedProviders = await tx.$queryRaw<LockedProviderRow[]>`
    SELECT id, code, name, email, "isActive", "monthlyQuota", "usedQuota", "quotaCycleMonth"
    FROM "providers"
    WHERE code = ANY(${candidateCodes}::text[])
    ORDER BY code ASC
    FOR UPDATE
  `;

  // 3. Roll over monthly quota cycle automatically if calendar month advanced
  const providersByCode = new Map<string, ProviderCandidate>();
  for (const row of lockedProviders) {
    let effectiveUsed = row.usedQuota;
    if (row.quotaCycleMonth !== cycleMonth) {
      await tx.$executeRaw`
        UPDATE "providers"
        SET "usedQuota" = 0,
            "quotaCycleMonth" = ${cycleMonth},
            "quotaResetAt" = NOW(),
            "updatedAt" = NOW()
        WHERE id = ${row.id}
      `;
      effectiveUsed = 0;
    }
    providersByCode.set(row.code, {
      id: row.id,
      code: row.code,
      name: row.name,
      email: row.email,
      isActive: row.isActive,
      monthlyQuota: row.monthlyQuota,
      usedQuota: effectiveUsed,
    });
  }

  return { rule, providersByCode };
}

/**
 * Creates a customer lead and automatically allocates it to exactly 3 eligible
 * providers inside a single atomic PostgreSQL transaction.
 */
export async function createAndDistributeLead(
  input: CreateLeadInput
): Promise<LeadCreationResult | LeadCreationFailure> {
  const service = await prisma.service.findUnique({
    where: { code: input.serviceCode },
  });

  if (!service) {
    return {
      ok: false,
      code: "SERVICE_NOT_FOUND",
      message: `Service ${input.serviceCode} was not found.`,
      httpStatus: 404,
    };
  }

  const cycleMonth = currentCycleMonth();

  try {
    const txResult = await withDeadlockRetry(() =>
      prisma.$transaction(
        async (tx) => {
          // Lock allocation rule + candidate providers in deterministic order
          const { rule, providersByCode } = await lockRuleAndProviders(
            tx,
            service.id,
            cycleMonth
          );

          // Insert lead first (database UNIQUE constraint on (mobile, serviceId)
          // guarantees zero duplicates even under simultaneous concurrent requests)
          const createdLead = await tx.lead.create({
            data: {
              customerName: input.customerName,
              mobile: input.mobile,
              city: input.city,
              serviceId: service.id,
              description: input.description,
              status: LeadStatus.PENDING_ALLOCATION,
              allocationAttempts: 1,
            },
          });

          // Decide allocation using strict mandatory + persistent round-robin rules
          const decision = selectProvidersForLead(rule, providersByCode);

          if (!decision.ok) {
            const pendingLead = await tx.lead.update({
              where: { id: createdLead.id },
              data: {
                status: LeadStatus.PENDING_ALLOCATION,
                pendingReason: decision.reason,
              },
            });

            return {
              lead: pendingLead,
              assigned: [] as Array<{
                providerCode: string;
                providerName: string;
                assignmentType: AssignmentType;
                notificationLogId: string;
              }>,
            };
          }

          // Atomically consume quota with conditional guard (defense in depth)
          const assigned: Array<{
            providerCode: string;
            providerName: string;
            assignmentType: AssignmentType;
            notificationLogId: string;
          }> = [];

          const now = new Date();
          for (const slot of decision.selected) {
            const updatedRows = await tx.$executeRaw`
              UPDATE "providers"
              SET "usedQuota" = "usedQuota" + 1,
                  "updatedAt" = NOW()
              WHERE id = ${slot.provider.id}
                AND "isActive" = true
                AND "usedQuota" < "monthlyQuota"
            `;

            if (updatedRows !== 1) {
              throw new Error(
                `Quota guard prevented over-allocation for ${slot.provider.name}.`
              );
            }

            const assignment = await tx.leadAssignment.create({
              data: {
                leadId: createdLead.id,
                providerId: slot.provider.id,
                assignmentType: slot.assignmentType,
                quotaMonth: cycleMonth,
                assignedAt: now,
              },
            });

            const notifLog = await tx.notificationLog.create({
              data: {
                leadAssignmentId: assignment.id,
                channel: "EMAIL",
                recipient: slot.provider.email,
                status: NotificationStatus.PENDING,
                attempts: 0,
              },
            });

            assigned.push({
              providerCode: slot.provider.code,
              providerName: slot.provider.name,
              assignmentType: slot.assignmentType,
              notificationLogId: notifLog.id,
            });
          }

          // Persist updated rotation cursor in PostgreSQL
          await tx.allocationRule.update({
            where: { id: rule.id },
            data: {
              rotationCursor: decision.nextRotationCursor,
              lastAllocatedAt: now,
            },
          });

          const distributedLead = await tx.lead.update({
            where: { id: createdLead.id },
            data: {
              status: LeadStatus.DISTRIBUTED,
              pendingReason: null,
              allocatedAt: now,
            },
          });

          return { lead: distributedLead, assigned };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          maxWait: 10_000,
          timeout: 15_000,
        }
      )
    );

    // Post-commit: dispatch email notifications.
    // Failure here NEVER rolls back or loses the saved lead/assignments!
    const notifIds = txResult.assigned.map((a) => a.notificationLogId);
    const notifResults = await dispatchNotificationsForLead(notifIds, {
      simulateFailure: input.simulateNotificationFailure,
    });
    const statusByLogId = new Map(notifResults.map((r) => [r.notificationLogId, r.status]));

    await publishEvent(
      txResult.lead.status === LeadStatus.DISTRIBUTED
        ? "LEAD_DISTRIBUTED"
        : "LEAD_PENDING",
      {
        leadId: txResult.lead.id,
        serviceCode: service.code,
        providerCodes: txResult.assigned.map((a) => a.providerCode),
        status: txResult.lead.status,
      }
    );

    return {
      ok: true,
      lead: {
        id: txResult.lead.id,
        customerName: txResult.lead.customerName,
        mobile: txResult.lead.mobile,
        city: txResult.lead.city,
        serviceCode: service.code,
        serviceName: service.name,
        description: txResult.lead.description,
        status: txResult.lead.status,
        pendingReason: txResult.lead.pendingReason,
        allocatedAt: txResult.lead.allocatedAt?.toISOString() ?? null,
        createdAt: txResult.lead.createdAt.toISOString(),
      },
      assignments: txResult.assigned.map((a) => ({
        providerCode: a.providerCode,
        providerName: a.providerName,
        assignmentType: a.assignmentType,
        notificationStatus: statusByLogId.get(a.notificationLogId) ?? NotificationStatus.PENDING,
      })),
      notifications: notifResults,
    };
  } catch (err) {
    if (isPrismaUniqueViolation(err)) {
      return {
        ok: false,
        code: "DUPLICATE_LEAD",
        message: `An enquiry from mobile ${input.mobile} for ${service.name} already exists.`,
        httpStatus: 409,
      };
    }

    if (err instanceof Error && err.message === "RULE_NOT_FOUND") {
      return {
        ok: false,
        code: "RULE_NOT_FOUND",
        message: `No allocation rule configured for ${service.name}.`,
        httpStatus: 500,
      };
    }

    console.error("Lead creation/distribution failed:", err);
    return {
      ok: false,
      code: "INTERNAL_ERROR",
      message: "Unable to process lead enquiry right now. Please try again.",
      httpStatus: 500,
    };
  }
}

/**
 * Retries allocation for PENDING_ALLOCATION leads atomically without ever
 * duplicating leads or assignments.
 */
export async function retryPendingLeadAllocations(leadIds?: string[]): Promise<{
  attempted: number;
  distributed: number;
  stillPending: number;
  details: Array<{
    leadId: string;
    serviceCode: string;
    status: LeadStatus;
    reason?: string | null;
    providers?: string[];
  }>;
}> {
  const pendingLeads = await prisma.lead.findMany({
    where: {
      status: LeadStatus.PENDING_ALLOCATION,
      ...(leadIds?.length ? { id: { in: leadIds } } : {}),
    },
    include: { service: true },
    orderBy: { createdAt: "asc" },
    take: 50,
  });

  const cycleMonth = currentCycleMonth();
  let distributed = 0;
  let stillPending = 0;
  const details: Array<{
    leadId: string;
    serviceCode: string;
    status: LeadStatus;
    reason?: string | null;
    providers?: string[];
  }> = [];

  for (const lead of pendingLeads) {
    const outcome = await withDeadlockRetry(() =>
      prisma.$transaction(
        async (tx) => {
          // Ensure lead hasn't already been allocated concurrently
          const currentLead = await tx.lead.findUnique({
            where: { id: lead.id },
            include: { assignments: true },
          });

          if (
            !currentLead ||
            currentLead.status === LeadStatus.DISTRIBUTED ||
            currentLead.assignments.length > 0
          ) {
            return {
              skipped: true as const,
              status: LeadStatus.DISTRIBUTED,
              reason: null,
              notificationLogIds: [] as string[],
              providers: [] as string[],
            };
          }

          const { rule, providersByCode } = await lockRuleAndProviders(
            tx,
            lead.serviceId,
            cycleMonth
          );

          const decision = selectProvidersForLead(rule, providersByCode);

          if (!decision.ok) {
            await tx.lead.update({
              where: { id: lead.id },
              data: {
                pendingReason: decision.reason,
                allocationAttempts: { increment: 1 },
              },
            });
            return {
              skipped: false as const,
              status: LeadStatus.PENDING_ALLOCATION,
              reason: decision.reason,
              notificationLogIds: [] as string[],
              providers: [] as string[],
            };
          }

          const now = new Date();
          const notifIds: string[] = [];
          const providerNames: string[] = [];

          for (const slot of decision.selected) {
            const updatedRows = await tx.$executeRaw`
              UPDATE "providers"
              SET "usedQuota" = "usedQuota" + 1,
                  "updatedAt" = NOW()
              WHERE id = ${slot.provider.id}
                AND "isActive" = true
                AND "usedQuota" < "monthlyQuota"
            `;
            if (updatedRows !== 1) {
              throw new Error(`Quota guard triggered for ${slot.provider.name}.`);
            }

            const assignment = await tx.leadAssignment.create({
              data: {
                leadId: lead.id,
                providerId: slot.provider.id,
                assignmentType: slot.assignmentType,
                quotaMonth: cycleMonth,
                assignedAt: now,
              },
            });

            const notifLog = await tx.notificationLog.create({
              data: {
                leadAssignmentId: assignment.id,
                channel: "EMAIL",
                recipient: slot.provider.email,
                status: NotificationStatus.PENDING,
                attempts: 0,
              },
            });

            notifIds.push(notifLog.id);
            providerNames.push(slot.provider.name);
          }

          await tx.allocationRule.update({
            where: { id: rule.id },
            data: {
              rotationCursor: decision.nextRotationCursor,
              lastAllocatedAt: now,
            },
          });

          await tx.lead.update({
            where: { id: lead.id },
            data: {
              status: LeadStatus.DISTRIBUTED,
              pendingReason: null,
              allocatedAt: now,
              allocationAttempts: { increment: 1 },
            },
          });

          return {
            skipped: false as const,
            status: LeadStatus.DISTRIBUTED,
            reason: null,
            notificationLogIds: notifIds,
            providers: providerNames,
          };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          maxWait: 10_000,
          timeout: 15_000,
        }
      )
    );

    if (outcome.notificationLogIds.length > 0) {
      await dispatchNotificationsForLead(outcome.notificationLogIds, {
        simulateFailure: false,
      });
    }

    if (outcome.status === LeadStatus.DISTRIBUTED) {
      if (!outcome.skipped) distributed++;
      details.push({
        leadId: lead.id,
        serviceCode: lead.service.code,
        status: LeadStatus.DISTRIBUTED,
        providers: outcome.providers,
      });
    } else {
      stillPending++;
      details.push({
        leadId: lead.id,
        serviceCode: lead.service.code,
        status: LeadStatus.PENDING_ALLOCATION,
        reason: outcome.reason,
      });
    }
  }

  if (distributed > 0) {
    await publishEvent("LEAD_DISTRIBUTED", { retried: true, distributed });
  }

  return {
    attempted: pendingLeads.length,
    distributed,
    stillPending,
    details,
  };
}
