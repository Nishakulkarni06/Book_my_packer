import crypto from "crypto";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { safeEqualString } from "./webhook-security";

export const TEST_TOOLS_COOKIE_NAME = "prowider_test_session";
export const TEST_TOOLS_HEADER_NAME = "x-test-tools-secret";
const SESSION_TTL_SECONDS = 60 * 60 * 8; // 8 hours

export function getTestToolsSecret(): string {
  const secret = process.env.TEST_TOOLS_SECRET;
  if (!secret || secret.length < 4) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("TEST_TOOLS_SECRET environment variable must be configured in production.");
    }
    return "prowider-admin-2026";
  }
  return secret;
}

function getSessionSigningSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (secret && secret.length >= 16) {
    return secret;
  }
  return crypto
    .createHash("sha256")
    .update(`prowider-session:${getTestToolsSecret()}`)
    .digest("hex");
}

export function createTestToolsSessionToken(nowMs: number = Date.now()): string {
  const exp = Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS;
  const payload = `admin.${exp}`;
  const sig = crypto
    .createHmac("sha256", getSessionSigningSecret())
    .update(payload)
    .digest("hex");
  return `${payload}.${sig}`;
}

export function verifyTestToolsSessionToken(token: string | undefined | null): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [role, expRaw, sig] = parts;
  if (role !== "admin") return false;
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;

  const payload = `${role}.${expRaw}`;
  const expected = crypto
    .createHmac("sha256", getSessionSigningSecret())
    .update(payload)
    .digest("hex");
  return safeEqualString(sig, expected);
}

export function verifyTestToolsPasscode(passcode: string | null | undefined): boolean {
  if (!passcode) return false;
  return safeEqualString(passcode.trim(), getTestToolsSecret());
}

export async function isTestToolsAuthorizedRequest(req: NextRequest): Promise<boolean> {
  // 1. Check header (for scripts / automated verification)
  const headerSecret = req.headers.get(TEST_TOOLS_HEADER_NAME);
  if (headerSecret && verifyTestToolsPasscode(headerSecret)) {
    return true;
  }
  // 2. Check signed httpOnly session cookie (for browser UI)
  const cookieToken = req.cookies.get(TEST_TOOLS_COOKIE_NAME)?.value;
  return verifyTestToolsSessionToken(cookieToken);
}

export async function isTestToolsAuthorizedServer(): Promise<boolean> {
  const store = await cookies();
  const cookieToken = store.get(TEST_TOOLS_COOKIE_NAME)?.value;
  return verifyTestToolsSessionToken(cookieToken);
}

export function getTestToolsCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  };
}
