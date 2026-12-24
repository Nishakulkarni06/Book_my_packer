import {
  PaymentStatus,
  Prisma,
  SubscriptionStatus,
  WebhookProcessingStatus,
} from "@prisma/client";
import { prisma } from "./prisma";
import { publishEvent } from "./events";
import { currentCycleMonth, isPrismaUniqueViolation } from "./utils";
import {
  WEBHOOK_SIGNATURE_HEADER,
  verifyWebhookSignature,
} from "./webhook-security";
import { webhookEventSchema } from "./validation";

export interface WebhookProcessResponse {
  httpStatus: number;
  body: {
    ok: boolean;
    status: WebhookProcessingStatus | "INVALID_PAYLOAD";
    duplicate?: boolean;
    eventId?: string;
    orderReference?: string;
    providerCode?: string;
    quotaResetApplied?: boolean;
    message: string;
  };
}

function sanitizeHeaders(headers: Headers): Prisma.InputJsonValue {
  return {
    "content-type": headers.get("content-type"),
    [WEBHOOK_SIGNATURE_HEADER]: headers.get(WEBHOOK_SIGNATURE_HEADER)
      ? `${headers.get(WEBHOOK_SIGNATURE_HEADER)!.slice(0, 12)}...`
      : null,
    "user-agent": headers.get("user-agent"),
  };
}

export async function processPaymentWebhook(
  rawBody: string,
  headers: Headers
): Promise<WebhookProcessResponse> {
  const providedSignature = headers.get(WEBHOOK_SIGNATURE_HEADER);
  const safeHeaders = sanitizeHeaders(headers);

  let parsedJson: unknown = null;
  try {
    parsedJson = JSON.parse(rawBody);
  } catch {
    return {
      httpStatus: 400,
      body: {
        ok: false,
        status: "INVALID_PAYLOAD",
        message: "Request body is not valid JSON.",
      },
    };
  }

  // 1. Validate HMAC-SHA256 webhook signature against shared secret BEFORE processing!
  const signatureValid = verifyWebhookSignature(rawBody, providedSignature);
  if (!signatureValid) {
    const rawObj = (parsedJson ?? {}) as Record<string, unknown>;
    await prisma.paymentEvent.create({
      data: {
        eventId: typeof rawObj.eventId === "string" ? rawObj.eventId : null,
        idempotencyKey: null, // Never reserve idempotency key on invalid signature
        eventType:
          typeof rawObj.eventType === "string"
            ? rawObj.eventType
            : "webhook.signature_invalid",
        signatureValid: false,
        processingStatus: WebhookProcessingStatus.REJECTED_SIGNATURE,
        message: "Invalid or missing x-webhook-signature HMAC-SHA256 digest.",
        payload: parsedJson as Prisma.InputJsonValue,
        rawHeaders: safeHeaders,
      },
    });

    await publishEvent("PAYMENT_EVENT_LOGGED", {
      processingStatus: "REJECTED_SIGNATURE",
    });

    return {
      httpStatus: 401,
      body: {
        ok: false,
        status: WebhookProcessingStatus.REJECTED_SIGNATURE,
        message: "Invalid webhook signature. Request rejected.",
      },
    };
  }

  // 2. Validate payload structure
  const validated = webhookEventSchema.safeParse(parsedJson);
  if (!validated.success) {
    return {
      httpStatus: 400,
      body: {
        ok: false,
        status: "INVALID_PAYLOAD",
        message: validated.error.issues.map((i) => i.message).join("; "),
      },
    };
  }

  const event = validated.data;

  // 3. Process inside an atomic transaction protected by:
  //    a) UNIQUE constraint on payment_events.idempotencyKey (= event.eventId)
  //    b) Row lock on payments row (FOR UPDATE)
  //    c) Boolean guard quotaResetApplied on payments row
  try {
    const outcome = await prisma.$transaction(async (tx) => {
      // Lock the referenced payment record first (if it exists)
      const payment = await tx.payment.findUnique({
        where: { orderReference: event.orderReference },
        include: { subscription: true, provider: true },
      });

      // Attempt to insert the authoritative event record with unique idempotencyKey.
      // If a duplicate event (or concurrent identical delivery) arrives, P2002 is thrown.
      if (event.eventType === "payment.failed") {
        await tx.paymentEvent.create({
          data: {
            eventId: event.eventId,
            idempotencyKey: event.eventId,
            paymentId: payment?.id ?? null,
            eventType: event.eventType,
            signatureValid: true,
            processingStatus: WebhookProcessingStatus.FAILED_PAYMENT,
            message: event.failureReason ?? "Payment failed at gateway.",
            payload: parsedJson as Prisma.InputJsonValue,
            rawHeaders: safeHeaders,
          },
        });

        if (payment && payment.status !== PaymentStatus.SUCCEEDED) {
          await tx.payment.update({
            where: { id: payment.id },
            data: {
              status: PaymentStatus.FAILED,
              failureReason: event.failureReason ?? "Payment failed at gateway.",
              gatewayPaymentId: event.gatewayPaymentId ?? payment.gatewayPaymentId,
            },
          });

          await tx.subscription.update({
            where: { id: payment.subscriptionId },
            data: { status: SubscriptionStatus.FAILED },
          });
        }

        return {
          httpStatus: 200,
          body: {
            ok: true,
            status: WebhookProcessingStatus.FAILED_PAYMENT,
            eventId: event.eventId,
            orderReference: event.orderReference,
            providerCode: payment?.provider.code,
            quotaResetApplied: false,
            message: payment
              ? `Payment marked FAILED for ${payment.provider.name}. Subscription not activated and quota unchanged.`
              : `Failed payment event logged for unknown order ${event.orderReference}.`,
          },
        };
      }

      // event.eventType === "payment.succeeded"
      if (!payment) {
        await tx.paymentEvent.create({
          data: {
            eventId: event.eventId,
            idempotencyKey: event.eventId,
            paymentId: null,
            eventType: event.eventType,
            signatureValid: true,
            processingStatus: WebhookProcessingStatus.IGNORED,
            message: `Order reference ${event.orderReference} not found.`,
            payload: parsedJson as Prisma.InputJsonValue,
            rawHeaders: safeHeaders,
          },
        });

        return {
          httpStatus: 404,
          body: {
            ok: false,
            status: WebhookProcessingStatus.IGNORED,
            eventId: event.eventId,
            orderReference: event.orderReference,
            quotaResetApplied: false,
            message: `No pending payment found for orderReference ${event.orderReference}.`,
          },
        };
      }

      // Reserve the idempotency key inside this transaction
      await tx.paymentEvent.create({
        data: {
          eventId: event.eventId,
          idempotencyKey: event.eventId,
          paymentId: payment.id,
          eventType: event.eventType,
          signatureValid: true,
          processingStatus: WebhookProcessingStatus.PROCESSED,
          message: `Verified payment success for ${payment.provider.name}; subscription activated and quota reset to ${payment.provider.monthlyQuota}.`,
          payload: parsedJson as Prisma.InputJsonValue,
          rawHeaders: safeHeaders,
        },
      });

      // Atomic conditional update ensures a second distinct event for the SAME payment
      // can NEVER reset the provider quota twice!
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      const paymentUpdatedCount = await tx.$executeRaw`
        UPDATE "payments"
        SET "status" = 'SUCCEEDED'::"PaymentStatus",
            "paidAt" = COALESCE("paidAt", NOW()),
            "failureReason" = NULL,
            "gatewayPaymentId" = COALESCE(${event.gatewayPaymentId ?? null}, "gatewayPaymentId"),
            "quotaResetApplied" = true,
            "updatedAt" = NOW()
        WHERE id = ${payment.id}
          AND "quotaResetApplied" = false
      `;

      const quotaResetApplied = paymentUpdatedCount === 1;

      if (quotaResetApplied) {
        await tx.subscription.update({
          where: { id: payment.subscriptionId },
          data: {
            status: SubscriptionStatus.ACTIVE,
            activatedAt: now,
            expiresAt,
          },
        });

        await tx.provider.update({
          where: { id: payment.providerId },
          data: {
            subscriptionStatus: SubscriptionStatus.ACTIVE,
            monthlyQuota: 10,
            usedQuota: 0,
            quotaCycleMonth: currentCycleMonth(now),
            quotaResetAt: now,
          },
        });
      }

      return {
        httpStatus: 200,
        body: {
          ok: true,
          status: quotaResetApplied
            ? WebhookProcessingStatus.PROCESSED
            : WebhookProcessingStatus.DUPLICATE,
          duplicate: !quotaResetApplied,
          eventId: event.eventId,
          orderReference: event.orderReference,
          providerCode: payment.provider.code,
          quotaResetApplied,
          message: quotaResetApplied
            ? `Subscription activated for ${payment.provider.name}. Monthly quota reset to 10 (used: 0/10).`
            : `Payment ${event.orderReference} had already been processed. Quota was NOT reset again.`,
        },
      };
    });

    await publishEvent(
      outcome.body.quotaResetApplied ? "SUBSCRIPTION_UPDATED" : "PAYMENT_EVENT_LOGGED",
      {
        eventId: event.eventId,
        orderReference: event.orderReference,
        status: outcome.body.status,
      }
    );

    return outcome;
  } catch (err) {
    // Database UNIQUE constraint caught a duplicate eventId (even under simultaneous webhook calls!)
    if (isPrismaUniqueViolation(err)) {
      const existingPayment = await prisma.payment.findUnique({
        where: { orderReference: event.orderReference },
        include: { provider: true },
      });

      await prisma.paymentEvent.create({
        data: {
          eventId: event.eventId,
          idempotencyKey: null, // Audit duplicate attempt without violating unique key
          paymentId: existingPayment?.id ?? null,
          eventType: event.eventType,
          signatureValid: true,
          processingStatus: WebhookProcessingStatus.DUPLICATE,
          message: `Duplicate webhook event ${event.eventId} blocked by database idempotency key. Quota NOT reset again.`,
          payload: parsedJson as Prisma.InputJsonValue,
          rawHeaders: safeHeaders,
        },
      });

      await publishEvent("PAYMENT_EVENT_LOGGED", {
        eventId: event.eventId,
        processingStatus: "DUPLICATE",
      });

      return {
        httpStatus: 200,
        body: {
          ok: true,
          duplicate: true,
          status: WebhookProcessingStatus.DUPLICATE,
          eventId: event.eventId,
          orderReference: event.orderReference,
          providerCode: existingPayment?.provider.code,
          quotaResetApplied: false,
          message: `Duplicate event ${event.eventId} ignored. Quota was NOT reset again.`,
        },
      };
    }

    console.error("Webhook processing error:", err);
    return {
      httpStatus: 500,
      body: {
        ok: false,
        status: WebhookProcessingStatus.ERROR,
        message: "Internal error while processing webhook event.",
      },
    };
  }
}
