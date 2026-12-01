import { NextResponse } from "next/server";
import { withErrors } from "@/lib/errors";
import type { IdContext } from "@/lib/http";
import { cancelDraft } from "@/lib/services/email/outreach.service";

export const POST = withErrors<IdContext>(async (_req, { params }) =>
  NextResponse.json({ outreach: await cancelDraft((await params).id) }),
);
