import { NextRequest } from "next/server";
import {
  eventEmitter,
  getEventsAfter,
  getLatestEventId,
  type ProwiderEventMessage,
} from "@/lib/events";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Server-Sent Events (SSE) stream for zero-refresh live dashboard updates.
 * Hybrid design:
 * 1. Subscribes to in-process EventEmitter for instant sub-50ms local updates.
 * 2. Periodically checks PostgreSQL system_events by monotonic BigInt cursor so
 *    updates also propagate across multiple serverless instances / containers.
 */
export async function GET(req: NextRequest) {
  const encoder = new TextEncoder();
  let lastSeenId = BigInt(0);

  try {
    lastSeenId = await getLatestEventId();
  } catch {
    lastSeenId = BigInt(0);
  }

  let closed = false;
  let dbPollTimer: ReturnType<typeof setInterval> | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    start(controller) {
      const send = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
        }
      };

      const sendEvent = (event: ProwiderEventMessage) => {
        try {
          const eventBigId = BigInt(event.id);
          if (eventBigId <= lastSeenId) return;
          lastSeenId = eventBigId;
        } catch {
          // ignore malformed id
        }
        send(`id: ${event.id}\nevent: update\ndata: ${JSON.stringify(event)}\n\n`);
      };

      // Initial connection frame
      send(
        `event: connected\ndata: ${JSON.stringify({
          ok: true,
          lastSeenId: lastSeenId.toString(),
          connectedAt: new Date().toISOString(),
        })}\n\n`
      );

      // 1. Instant local listener
      const onLocalEvent = (event: ProwiderEventMessage) => {
        sendEvent(event);
      };
      eventEmitter.on("prowider:event", onLocalEvent);

      // 2. Cross-instance DB poll fallback (every 2.5s)
      dbPollTimer = setInterval(async () => {
        if (closed) return;
        try {
          const missed = await getEventsAfter(lastSeenId);
          for (const evt of missed) {
            sendEvent(evt);
          }
        } catch {
          // Ignore transient DB hiccup and try next tick
        }
      }, 2500);

      // 3. Keepalive heartbeat (every 15s) to prevent proxy timeouts
      heartbeatTimer = setInterval(() => {
        send(`: ping ${Date.now()}\n\n`);
      }, 15_000);

      const cleanup = () => {
        if (closed) return;
        closed = true;
        eventEmitter.off("prowider:event", onLocalEvent);
        if (dbPollTimer) clearInterval(dbPollTimer);
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        try {
          controller.close();
        } catch {
          // stream already closed
        }
      };

      req.signal.addEventListener("abort", cleanup);
    },
    cancel() {
      closed = true;
      if (dbPollTimer) clearInterval(dbPollTimer);
      if (heartbeatTimer) clearInterval(heartbeatTimer);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
