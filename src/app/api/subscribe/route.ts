import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { PaymentStatus, SubscriptionStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { subscribeSchema } from "@/lib/validation";
import { publishEvent } from "@/lib/events";

export const dynamic = "force-dynamic";

/**
 * POST /api/subscribe
 * Creates a PENDING subscription and PENDING payment record.
 * IMPORTANT: Does NOT activate the subscription or reset quota.
 * Activation only occurs after a verified HMAC-signed payment webhook succeeds.
 */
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

  const parsed = subscribeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Invalid subscription request.",
      },
      { status: 400 }
    );
  }

  const provider = await prisma.provider.findUnique({
    where: { code: parsed.data.providerCode },
  });

  if (!provider) {
    return NextResponse.json(
      { ok: false, message: `Provider ${parsed.data.providerCode} not found.` },
      { status: 404 }
    );
  }

  const suffix = crypto.randomBytes(6).toString("hex");
  const orderReference = `ord_${provider.code.toLowerCase()}_${suffix}`;
  const paymentReference = `sub_${provider.code.toLowerCase()}_${suffix}`;
  const amountInPaise = parsed.data.amountInPaise ?? 99900;
  const planName = parsed.data.planName ?? "Monthly Pro Quota (10 Leads)";

  const result = await prisma.$transaction(async (tx) => {
    const subscription = await tx.subscription.create({
      data: {
        providerId: provider.id,
        planName,
        amountInPaise,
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
        amountInPaise,
        currency: "INR",
        status: PaymentStatus.PENDING,
        quotaResetApplied: false,
      },
    });

    return { subscription, payment };
  });

  await publishEvent("PAYMENT_EVENT_LOGGED", {
    action: "SUBSCRIPTION_CREATED",
    providerCode: provider.code,
    orderReference,
  });

  return NextResponse.json(
    {
      ok: true,
      message:
        "Pending subscription and payment record created. Subscription will NOT activate until a verified payment webhook arrives.",
      subscription: {
        id: result.subscription.id,
        providerCode: provider.code,
        providerName: provider.name,
        planName: result.subscription.planName,
        amountInPaise: result.subscription.amountInPaise,
        currency: result.subscription.currency,
        status: result.subscription.status,
        paymentReference: result.subscription.paymentReference,
      },
      payment: {
        id: result.payment.id,
        orderReference: result.payment.orderReference,
        status: result.payment.status,
        quotaResetApplied: result.payment.quotaResetApplied,
      },
    },
    { status: 201 }
  );
}
