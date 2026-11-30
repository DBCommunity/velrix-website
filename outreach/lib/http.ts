import { AppError } from "./errors";

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new AppError("Ongeldige JSON in request body", 400, "invalid_json");
  }
}

export type IdContext = { params: Promise<{ id: string }> };
