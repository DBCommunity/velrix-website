import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { ConfigError } from "./env";
import { logger } from "./logger";

/** Fout met een duidelijke, voor de gebruiker bedoelde melding en HTTP-status. */
export class AppError extends Error {
  constructor(
    message: string,
    public status = 400,
    public code = "bad_request",
  ) {
    super(message);
  }
}

export class NotFoundError extends AppError {
  constructor(what = "Record") {
    super(`${what} niet gevonden`, 404, "not_found");
  }
}

/** Zet elke fout om in een nette JSON-response; crasht nooit. */
export function errorResponse(err: unknown): NextResponse {
  if (err instanceof ZodError) {
    return NextResponse.json(
      {
        error: "Ongeldige invoer",
        code: "validation_error",
        issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      },
      { status: 422 },
    );
  }
  if (err instanceof AppError) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
  }
  if (err instanceof ConfigError) {
    logger.error("Configuratiefout", { err });
    return NextResponse.json({ error: err.message, code: "config_error" }, { status: 500 });
  }
  // Postgres unique violation
  if (typeof err === "object" && err && (err as { code?: string }).code === "23505") {
    return NextResponse.json(
      { error: "Dit record bestaat al (dubbele invoer).", code: "duplicate" },
      { status: 409 },
    );
  }
  logger.error("Onverwachte fout in API-route", { err });
  return NextResponse.json(
    { error: "Er ging iets mis op de server. Bekijk de logs voor details.", code: "internal_error" },
    { status: 500 },
  );
}

type Handler<C> = (req: Request, ctx: C) => Promise<Response>;

/** Wrapper voor route handlers: vangt alle fouten af. */
export function withErrors<C>(handler: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    try {
      return await handler(req, ctx);
    } catch (err) {
      return errorResponse(err);
    }
  };
}
