import { NextResponse } from "next/server";
import { z } from "zod";
import {
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  authConfigured,
  checkPassword,
  createSessionToken,
} from "@/lib/auth";
import { AppError, withErrors } from "@/lib/errors";
import { readJson } from "@/lib/http";
import { logger } from "@/lib/logger";

const schema = z.object({ password: z.string().min(1).max(500) });

export const POST = withErrors(async (req) => {
  if (!authConfigured()) {
    throw new AppError(
      "Login is niet geconfigureerd: zet ADMIN_PASSWORD (min. 8 tekens) en SESSION_SECRET (min. 32 tekens) in .env.local.",
      500,
      "config_error",
    );
  }
  const { password } = schema.parse(await readJson(req));
  if (!checkPassword(password)) {
    // Kleine vertraging maakt brute-forcen onaantrekkelijk.
    await new Promise((r) => setTimeout(r, 750));
    logger.warn("Mislukte loginpoging");
    throw new AppError("Onjuist wachtwoord", 401, "invalid_credentials");
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await createSessionToken(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  return res;
});
