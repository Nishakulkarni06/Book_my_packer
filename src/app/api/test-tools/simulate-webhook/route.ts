import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { PaymentStatus, SubscriptionStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isTestToolsAuthorizedRequest } from "@/lib/test-auth";
import { simulateWebhookActionSchema } from "@/lib/validation";
import {
  WEBHOOK_SIGNATURE_HEADER,
  computeWebhookSignature,
} from "@/lib/webhook-security";
import { processPaymentWebhook } from "@/lib/webhook-service";

export const dynamic = "force-dynamic";

async function ensurePendingPayment(providerCode: string) {
  const provider = await prisma.provider.findUnique({
    where: { code: providerCode },
  });
  if (!provider) {
    throw new Error(`Provider ${providerCode} not found.`);
  }

  const suffix = crypto.randomBytes(6).toString("hex");
  const orderReference = `ord_${provider.code.toLowerCase()}_${suffix}`;
  const paymentReference = `sub_${provider.code.toLowerCase()}_${suffix}`;

  const created = await prisma.$transaction(async (tx) => {
    const subscription = await tx.subscription.create({
      data: {
        providerId: provider.id,
        planName: "Monthly Pro Quota (10 Leads)",
        amountInPaise: 99900,
        currency: "INR",
        status: SubscriptionStatus.PENDING,
        paymentReference,
      },
    });
    const payment = await tx.payment.create({
      data: {
        subscriptionId: subscription.id,
        providerId: provider.id,
        orderReference,
        amountInPaise: 99900,
        currency: "INR",
        status: PaymentStatus.PENDING,
        quotaResetApplied: false,
      },
    });
    return { subscription, payment };
  });

  return { provider, ...created };
}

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

  const parsed = simulateWebhookActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Invalid webhook simulation request.",
      },
      { status: 400 }
    );
  }

  const { action, providerCode = "PROVIDER_1" } = parsed.data;

  try {
    if (action === "SUCCESS") {
      let orderReference = parsed.data.orderReference;
      if (!orderReference) {
        const created = await ensurePendingPayment(providerCode);
        orderReference = created.payment.orderReference;
      }

      const eventId = `evt_ok_${crypto.randomBytes(6).toString("hex")}`;
      const payload = {
        eventId,
        eventType: "payment.succeeded",
        orderReference,
        gatewayPaymentId: `pay_gw_${crypto.randomBytes(5).toString("hex")}`,
        amountInPaise: 99900,
        currency: "INR",
        timestamp: new Date().toISOString(),
      };
      const rawBody = JSON.stringify(payload);
      const signature = computeWebhookSignature(rawBody);
      const headers = new Headers({
        "content-type": "application/json",
        [WEBHOOK_SIGNATURE_HEADER]: signature,
      });

      const result = await processPaymentWebhook(rawBody, headers);
      return NextResponse.json({
        ok: true,
        action,
        webhookHttpStatus: result.httpStatus,
        eventId,
        orderReference,
        result: result.body,
      });
    }

    if (action === "FAILED") {
      let orderReference = parsed.data.orderReference;
      if (!orderReference) {
        const created = await ensurePendingPayment(providerCode);
        orderReference = created.payment.orderReference;
      }

      const eventId = `evt_fail_${crypto.randomBytes(6).toString("hex")}`;
      const payload = {
        eventId,
        eventType: "payment.failed",
        orderReference,
        gatewayPaymentId: `pay_gw_${crypto.randomBytes(5).toString("hex")}`,
        failureReason: "Simulated bank decline (insufficient funds).",
        timestamp: new Date().toISOString(),
      };
      const rawBody = JSON.stringify(payload);
      const signature = computeWebhookSignature(rawBody);
      const headers = new Headers({
        "content-type": "application/json",
        [WEBHOOK_SIGNATURE_HEADER]: signature,
      });

      const result = await processPaymentWebhook(rawBody, headers);
      return NextResponse.json({
        ok: true,
        action,
        webhookHttpStatus: result.httpStatus,
        eventId,
        orderReference,
        result: result.body,
      });
    }

    if (action === "DUPLICATE") {
      let eventId = parsed.data.eventId;
      let orderReference = parsed.data.orderReference;

      if (!eventId || !orderReference) {
        const lastEvent = await prisma.paymentEvent.findFirst({
          where: {
            processingStatus: "PROCESSED",
            eventType: "payment.succeeded",
            eventId: { not: null },
          },
          include: { payment: true },
          orderBy: { processedAt: "desc" },
        });

        if (!lastEvent || !lastEvent.eventId || !lastEvent.payment) {
          return NextResponse.json(
            {
              ok: false,
              message:
                "No previously processed payment event found. Run 'Simulate Successful Payment' first, then replay duplicate.",
            },
            { status: 400 }
          );
        }
        eventId = lastEvent.eventId;
        orderReference = lastEvent.payment.orderReference;
      }

      const payload = {
        eventId,
        eventType: "payment.succeeded",
        orderReference,
        timestamp: new Date().toISOString(),
      };
      const rawBody = JSON.stringify(payload);
      const signature = computeWebhookSignature(rawBody);
      const headers = new Headers({
        "content-type": "application/json",
        [WEBHOOK_SIGNATURE_HEADER]: signature,
      });

      const result = await processPaymentWebhook(rawBody, headers);
      return NextResponse.json({
        ok: true,
        action,
        webhookHttpStatus: result.httpStatus,
        eventId,
        orderReference,
        result: result.body,
      });
    }

    // INVALID_SIGNATURE
    const eventId = `evt_bad_${crypto.randomBytes(6).toString("hex")}`;
    const orderReference = parsed.data.orderReference ?? `ord_forged_${crypto.randomBytes(4).toString("hex")}`;
    const payload = {
      eventId,
      eventType: "payment.succeeded",
      orderReference,
      amountInPaise: 99900,
      currency: "INR",
      timestamp: new Date().toISOString(),
    };
    const rawBody = JSON.stringify(payload);
    const headers = new Headers({
      "content-type": "application/json",
      [WEBHOOK_SIGNATURE_HEADER]: "deadbeef00112233445566778899aabbccddeeff00112233445566778899aabb",
    });

    const result = await processPaymentWebhook(rawBody, headers);
    return NextResponse.json({
      ok: true,
      action,
      webhookHttpStatus: result.httpStatus,
      eventId,
      orderReference,
      result: result.body,
    });
  } catch (err) {
    console.error("POST /api/test-tools/simulate-webhook failed:", err);
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : "Simulation failed." },
      { status: 500 }
    );
  }
}
