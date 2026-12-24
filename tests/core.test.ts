import test from "node:test";
import assert from "node:assert/strict";
import {
  selectProvidersForLead,
  type ProviderCandidate,
} from "../src/lib/allocation-engine";
import {
  computeWebhookSignature,
  verifyWebhookSignature,
} from "../src/lib/webhook-security";
import { normalizeMobile } from "../src/lib/utils";
import {
  createTestToolsSessionToken,
  verifyTestToolsSessionToken,
} from "../src/lib/test-auth";

function makeProviders(
  overrides: Partial<Record<string, Partial<ProviderCandidate>>> = {}
): Map<string, ProviderCandidate> {
  const map = new Map<string, ProviderCandidate>();
  for (let i = 1; i <= 8; i++) {
    const code = `PROVIDER_${i}`;
    map.set(code, {
      id: `id_${i}`,
      code,
      name: `Provider ${i}`,
      email: `provider${i}@prowider.example`,
      isActive: true,
      monthlyQuota: 10,
      usedQuota: 0,
      ...overrides[code],
    });
  }
  return map;
}

test("Service 1: P1 mandatory + fair rotation across P2, P3, P4", () => {
  const providers = makeProviders();
  let cursor = 0;
  const counts: Record<string, number> = { PROVIDER_1: 0, PROVIDER_2: 0, PROVIDER_3: 0, PROVIDER_4: 0 };

  for (let i = 0; i < 3; i++) {
    const res = selectProvidersForLead(
      {
        requiredTotal: 3,
        mandatoryProviderCodes: ["PROVIDER_1"],
        rotatingProviderCodes: ["PROVIDER_2", "PROVIDER_3", "PROVIDER_4"],
        rotationCursor: cursor,
      },
      providers
    );
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.selected.length, 3);
    assert.equal(res.selected[0].provider.code, "PROVIDER_1");
    assert.equal(res.selected[0].assignmentType, "MANDATORY");
    const uniqueCodes = new Set(res.selected.map((s) => s.provider.code));
    assert.equal(uniqueCodes.size, 3);

    for (const s of res.selected) {
      counts[s.provider.code] = (counts[s.provider.code] ?? 0) + 1;
    }
    cursor = res.nextRotationCursor;
  }

  assert.equal(counts.PROVIDER_1, 3);
  assert.equal(counts.PROVIDER_2, 2);
  assert.equal(counts.PROVIDER_3, 2);
  assert.equal(counts.PROVIDER_4, 2);
  assert.equal(cursor, 0);
});

test("Service 2: P5 mandatory + fair rotation across P6, P7, P8", () => {
  const providers = makeProviders();
  const res1 = selectProvidersForLead(
    {
      requiredTotal: 3,
      mandatoryProviderCodes: ["PROVIDER_5"],
      rotatingProviderCodes: ["PROVIDER_6", "PROVIDER_7", "PROVIDER_8"],
      rotationCursor: 0,
    },
    providers
  );
  assert.equal(res1.ok, true);
  if (!res1.ok) return;
  assert.deepEqual(
    res1.selected.map((s) => s.provider.code),
    ["PROVIDER_5", "PROVIDER_6", "PROVIDER_7"]
  );
  assert.equal(res1.nextRotationCursor, 2);

  const res2 = selectProvidersForLead(
    {
      requiredTotal: 3,
      mandatoryProviderCodes: ["PROVIDER_5"],
      rotatingProviderCodes: ["PROVIDER_6", "PROVIDER_7", "PROVIDER_8"],
      rotationCursor: res1.nextRotationCursor,
    },
    providers
  );
  assert.equal(res2.ok, true);
  if (!res2.ok) return;
  assert.deepEqual(
    res2.selected.map((s) => s.provider.code),
    ["PROVIDER_5", "PROVIDER_8", "PROVIDER_6"]
  );
});

test("Service 3: P1 and P4 mandatory + round-robin across 6 rotating providers", () => {
  const providers = makeProviders();
  let cursor = 0;
  const pickedRotating: string[] = [];

  for (let i = 0; i < 6; i++) {
    const res = selectProvidersForLead(
      {
        requiredTotal: 3,
        mandatoryProviderCodes: ["PROVIDER_1", "PROVIDER_4"],
        rotatingProviderCodes: [
          "PROVIDER_2",
          "PROVIDER_3",
          "PROVIDER_5",
          "PROVIDER_6",
          "PROVIDER_7",
          "PROVIDER_8",
        ],
        rotationCursor: cursor,
      },
      providers
    );
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.selected.length, 3);
    assert.equal(res.selected[0].provider.code, "PROVIDER_1");
    assert.equal(res.selected[1].provider.code, "PROVIDER_4");
    assert.equal(res.selected[2].assignmentType, "ROTATION");
    pickedRotating.push(res.selected[2].provider.code);
    cursor = res.nextRotationCursor;
  }

  assert.deepEqual(pickedRotating, [
    "PROVIDER_2",
    "PROVIDER_3",
    "PROVIDER_5",
    "PROVIDER_6",
    "PROVIDER_7",
    "PROVIDER_8",
  ]);
  assert.equal(cursor, 0);
});

test("Blocks allocation when mandatory provider is inactive", () => {
  const providers = makeProviders({ PROVIDER_1: { isActive: false } });
  const res = selectProvidersForLead(
    {
      requiredTotal: 3,
      mandatoryProviderCodes: ["PROVIDER_1"],
      rotatingProviderCodes: ["PROVIDER_2", "PROVIDER_3", "PROVIDER_4"],
      rotationCursor: 0,
    },
    providers
  );
  assert.equal(res.ok, false);
  if (res.ok) return;
  assert.match(res.reason, /Provider 1 is inactive/);
  assert.equal(res.nextRotationCursor, 0);
});

test("Blocks allocation when mandatory provider quota is exhausted", () => {
  const providers = makeProviders({ PROVIDER_4: { usedQuota: 10, monthlyQuota: 10 } });
  const res = selectProvidersForLead(
    {
      requiredTotal: 3,
      mandatoryProviderCodes: ["PROVIDER_1", "PROVIDER_4"],
      rotatingProviderCodes: [
        "PROVIDER_2",
        "PROVIDER_3",
        "PROVIDER_5",
        "PROVIDER_6",
        "PROVIDER_7",
        "PROVIDER_8",
      ],
      rotationCursor: 2,
    },
    providers
  );
  assert.equal(res.ok, false);
  if (res.ok) return;
  assert.match(res.reason, /Provider 4 has exhausted monthly quota/);
  assert.equal(res.nextRotationCursor, 2);
});

test("Skips inactive rotating provider without partial allocation", () => {
  const providers = makeProviders({ PROVIDER_2: { isActive: false } });
  const res = selectProvidersForLead(
    {
      requiredTotal: 3,
      mandatoryProviderCodes: ["PROVIDER_1"],
      rotatingProviderCodes: ["PROVIDER_2", "PROVIDER_3", "PROVIDER_4"],
      rotationCursor: 0,
    },
    providers
  );
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.deepEqual(
    res.selected.map((s) => s.provider.code),
    ["PROVIDER_1", "PROVIDER_3", "PROVIDER_4"]
  );
});

test("Returns ok: false if insufficient rotating providers remain", () => {
  const providers = makeProviders({
    PROVIDER_2: { usedQuota: 10 },
    PROVIDER_3: { isActive: false },
  });
  const res = selectProvidersForLead(
    {
      requiredTotal: 3,
      mandatoryProviderCodes: ["PROVIDER_1"],
      rotatingProviderCodes: ["PROVIDER_2", "PROVIDER_3", "PROVIDER_4"],
      rotationCursor: 0,
    },
    providers
  );
  assert.equal(res.ok, false);
  if (res.ok) return;
  assert.match(res.reason, /Insufficient eligible rotating providers/);
});

test("Webhook HMAC-SHA256 verification accepts valid and rejects tampered payloads", () => {
  const secret = "test-webhook-secret-value-1234";
  const body = JSON.stringify({ eventId: "evt_1", eventType: "payment.succeeded" });
  const sig = computeWebhookSignature(body, secret);

  assert.equal(verifyWebhookSignature(body, sig, secret), true);
  assert.equal(verifyWebhookSignature(body, `sha256=${sig}`, secret), true);
  assert.equal(verifyWebhookSignature(body + " ", sig, secret), false);
  assert.equal(verifyWebhookSignature(body, "deadbeef", secret), false);
  assert.equal(verifyWebhookSignature(body, null, secret), false);
  assert.equal(verifyWebhookSignature(body, sig, "wrong-secret"), false);
});

test("Mobile number normalization handles country prefix and formatting", () => {
  assert.equal(normalizeMobile("9999999999"), "9999999999");
  assert.equal(normalizeMobile("+91 99999-99999"), "9999999999");
  assert.equal(normalizeMobile("09999999999"), "9999999999");
});

test("Test tools session token validates authentic tokens and rejects expired/forged tokens", () => {
  const token = createTestToolsSessionToken(Date.now());
  assert.equal(verifyTestToolsSessionToken(token), true);
  assert.equal(verifyTestToolsSessionToken(token + "x"), false);
  const expired = createTestToolsSessionToken(Date.now() - 10 * 60 * 60 * 1000);
  assert.equal(verifyTestToolsSessionToken(expired), false);
});
