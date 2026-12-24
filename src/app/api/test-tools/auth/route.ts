import { NextRequest, NextResponse } from "next/server";
import {
  TEST_TOOLS_COOKIE_NAME,
  createTestToolsSessionToken,
  getTestToolsCookieOptions,
  isTestToolsAuthorizedRequest,
  verifyTestToolsPasscode,
} from "@/lib/test-auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const authorized = await isTestToolsAuthorizedRequest(req);
  return NextResponse.json({ ok: true, authorized });
}

export async function POST(req: NextRequest) {
  let body: { passcode?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, message: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  if (!verifyTestToolsPasscode(body.passcode)) {
    return NextResponse.json(
      { ok: false, message: "Invalid test tools passcode." },
      { status: 401 }
    );
  }

  const token = createTestToolsSessionToken();
  const res = NextResponse.json({
    ok: true,
    authorized: true,
    message: "Test tools unlocked.",
  });
  res.cookies.set(TEST_TOOLS_COOKIE_NAME, token, getTestToolsCookieOptions());
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true, authorized: false });
  res.cookies.set(TEST_TOOLS_COOKIE_NAME, "", {
    ...getTestToolsCookieOptions(),
    maxAge: 0,
  });
  return res;
}
