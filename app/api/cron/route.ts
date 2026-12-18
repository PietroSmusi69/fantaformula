import { timingSafeEqual } from "node:crypto";
import { env, ensure } from "../../../src/db";
import { sync } from "../../../src/sync";
import { json, problem } from "../../../src/http";
export const maxDuration = 120;
export async function POST(req: Request) {
  try {
    const a = Buffer.from(req.headers.get("authorization") || ""),
      b = Buffer.from("Bearer " + env("CRON_SECRET"));
    ensure(
      b.length >= 39 && a.length === b.length && timingSafeEqual(a, b),
      "Non autorizzato.",
      403,
    );
    return json(await sync(null));
  } catch (e) {
    return problem(e);
  }
}
