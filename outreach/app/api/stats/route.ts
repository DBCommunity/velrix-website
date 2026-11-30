import { NextResponse } from "next/server";
import { getDashboardStats } from "@/database/repositories/stats";
import { withErrors } from "@/lib/errors";

export const dynamic = "force-dynamic";

export const GET = withErrors(async () => NextResponse.json({ stats: await getDashboardStats() }));
