import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { isTestToolsAuthorizedRequest } from "@/lib/test-auth";
import { SERVICE_CODES, simulateBatchSchema } from "@/lib/validation";
import { createAndDistributeLead } from "@/lib/lead-service";

export const dynamic = "force-dynamic";

const SAMPLE_NAMES = [
  "Aarav Sharma",
  "Priya Nair",
  "Rohan Verma",
  "Ananya Iyer",
  "Vikram Singh",
  "Sneha Patel",
  "Karthik Reddy",
  "Meera Joshi",
  "Arjun Mehta",
  "Divya Kulkarni",
];

const SAMPLE_CITIES = [
  "Bengaluru",
  "Mumbai",
  "Pune",
  "Hyderabad",
  "Chennai",
  "Delhi",
  "Ahmedabad",
  "Jaipur",
];

function generateUniqueMobile(seedIndex: number): string {
  const randomDigits = crypto.randomInt(1000000, 9999999).toString();
  const suffix = String((seedIndex + crypto.randomInt(10, 99)) % 100).padStart(2, "0");
  return `9${randomDigits}${suffix}`;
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

  const parsed = simulateBatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Invalid batch parameters.",
      },
      { status: 400 }
    );
  }

  const { count, serviceCode, simulateNotificationFailure } = parsed.data;
  const startedAt = Date.now();

  const requests = Array.from({ length: count }, (_, idx) => {
    const resolvedService =
      serviceCode === "RANDOM"
        ? SERVICE_CODES[idx % SERVICE_CODES.length]
        : serviceCode;
    const customerName = `${SAMPLE_NAMES[idx % SAMPLE_NAMES.length]} #${crypto
      .randomBytes(2)
      .toString("hex")
      .toUpperCase()}`;
    const city = SAMPLE_CITIES[(idx + crypto.randomInt(0, 8)) % SAMPLE_CITIES.length];
    const mobile = generateUniqueMobile(idx);

    return createAndDistributeLead({
      customerName,
      mobile,
      city,
      serviceCode: resolvedService,
      description: `Automated concurrency test enquiry #${idx + 1} for ${resolvedService} in ${city}.`,
      simulateNotificationFailure,
    });
  });

  // Fire ALL requests simultaneously to stress-test locking, quotas, and unique constraints
  const results = await Promise.all(requests);
  const durationMs = Date.now() - startedAt;

  let distributed = 0;
  let pending = 0;
  let duplicates = 0;
  let errors = 0;
  let failedNotifications = 0;

  const items = results.map((res, idx) => {
    if (!res.ok) {
      if (res.code === "DUPLICATE_LEAD") duplicates++;
      else errors++;
      return {
        index: idx + 1,
        ok: false,
        code: res.code,
        message: res.message,
      };
    }

    if (res.lead.status === "DISTRIBUTED") distributed++;
    else pending++;

    const notifFails = res.notifications.filter((n) => n.status === "FAILED").length;
    failedNotifications += notifFails;

    return {
      index: idx + 1,
      ok: true,
      leadId: res.lead.id,
      serviceCode: res.lead.serviceCode,
      mobile: res.lead.mobile,
      status: res.lead.status,
      pendingReason: res.lead.pendingReason,
      assignedProviders: res.assignments.map(
        (a) => `${a.providerName} (${a.assignmentType === "MANDATORY" ? "M" : "R"})`
      ),
      failedNotifications: notifFails,
    };
  });

  return NextResponse.json({
    ok: true,
    requested: count,
    durationMs,
    summary: {
      distributed,
      pending,
      duplicates,
      errors,
      failedNotifications,
    },
    items,
  });
}
