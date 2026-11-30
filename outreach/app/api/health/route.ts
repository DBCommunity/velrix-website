import { NextResponse } from "next/server";
import { queryOne } from "@/lib/db";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

/** Publieke health check: draait de app en is de database bereikbaar? */
export async function GET() {
  try {
    await queryOne(`select 1 as ok`);
    return NextResponse.json({ ok: true, database: "up" });
  } catch (err) {
    logger.error("Health check: database onbereikbaar", { err });
    return NextResponse.json({ ok: false, database: "down" }, { status: 503 });
  }
}
