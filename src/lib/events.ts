import { EventEmitter } from "events";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

export type ProwiderEventType =
  | "LEAD_DISTRIBUTED"
  | "LEAD_PENDING"
  | "PROVIDER_UPDATED"
  | "SUBSCRIPTION_UPDATED"
  | "NOTIFICATION_UPDATED"
  | "PAYMENT_EVENT_LOGGED";

export interface ProwiderEventMessage {
  id: string;
  eventType: ProwiderEventType;
  payload: Record<string, unknown>;
  createdAt: string;
}

const globalForEvents = globalThis as unknown as {
  prowiderEmitter: EventEmitter | undefined;
};

export const eventEmitter =
  globalForEvents.prowiderEmitter ?? new EventEmitter();
eventEmitter.setMaxListeners(100);

if (process.env.NODE_ENV !== "production") {
  globalForEvents.prowiderEmitter = eventEmitter;
}

/**
 * Persists a real-time event in PostgreSQL (works across multiple serverless instances)
 * and emits immediately in-process (sub-50ms local SSE updates).
 */
export async function publishEvent(
  eventType: ProwiderEventType,
  payload: Record<string, unknown> = {}
): Promise<void> {
  try {
    const record = await prisma.systemEvent.create({
      data: {
        eventType,
        payload: payload as Prisma.InputJsonValue,
      },
    });
    const message: ProwiderEventMessage = {
      id: record.id.toString(),
      eventType,
      payload,
      createdAt: record.createdAt.toISOString(),
    };
    eventEmitter.emit("prowider:event", message);
  } catch (err) {
    console.error("Failed to publish system event:", err);
  }
}

export async function getLatestEventId(): Promise<bigint> {
  const latest = await prisma.systemEvent.findFirst({
    orderBy: { id: "desc" },
    select: { id: true },
  });
  return latest?.id ?? BigInt(0);
}

export async function getEventsAfter(afterId: bigint): Promise<ProwiderEventMessage[]> {
  const rows = await prisma.systemEvent.findMany({
    where: { id: { gt: afterId } },
    orderBy: { id: "asc" },
    take: 50,
  });
  return rows.map((row) => ({
    id: row.id.toString(),
    eventType: row.eventType as ProwiderEventType,
    payload: (row.payload ?? {}) as Record<string, unknown>,
    createdAt: row.createdAt.toISOString(),
  }));
}
