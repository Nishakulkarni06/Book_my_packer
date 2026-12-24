import crypto from "crypto";

export const WEBHOOK_SIGNATURE_HEADER = "x-webhook-signature";
export const WEBHOOK_TIMESTAMP_HEADER = "x-webhook-timestamp";

export function getWebhookSecret(): string {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret || secret.length < 8) {
    // Stable fallback ONLY in local dev/test to avoid crashing when unconfigured;
    // README documents setting a strong random secret in production.
    if (process.env.NODE_ENV === "production") {
      throw new Error("WEBHOOK_SECRET environment variable must be configured in production.");
    }
    return "prowider-dev-webhook-secret-change-me";
  }
  return secret;
}

export function computeWebhookSignature(rawBody: string, secret: string = getWebhookSecret()): string {
  return crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

export function safeEqualHex(a: string, b: string): boolean {
  const normalizedA = a.trim().toLowerCase().replace(/^sha256=/, "");
  const normalizedB = b.trim().toLowerCase().replace(/^sha256=/, "");
  if (normalizedA.length === 0 || normalizedA.length !== normalizedB.length) {
    return false;
  }
  const bufA = Buffer.from(normalizedA, "utf8");
  const bufB = Buffer.from(normalizedB, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyWebhookSignature(
  rawBody: string,
  providedSignature: string | null | undefined,
  secret: string = getWebhookSecret()
): boolean {
  if (!providedSignature || typeof providedSignature !== "string") {
    return false;
  }
  const expected = computeWebhookSignature(rawBody, secret);
  return safeEqualHex(providedSignature, expected);
}

export function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}
