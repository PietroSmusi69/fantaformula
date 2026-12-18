import { account, identity } from "../../../src/auth";
import { run } from "../../../src/league";
import { sync, rosterFromYear } from "../../../src/sync";
import { ensure, member, tx } from "../../../src/db";
import { json, problem, sameSite } from "../../../src/http";
import { z } from "zod";
export const maxDuration = 120;
export async function POST(req: Request) {
  try {
    sameSite(req);
    ensure(
      req.headers.get("content-type")?.startsWith("application/json"),
      "Usa JSON.",
    );
    const raw = await req.text();
    ensure(raw.length < 150000, "Richiesta troppo grande.");
    const b = z
      .object({ action: z.string() })
      .passthrough()
      .parse(JSON.parse(raw));
    if (
      ["login", "register", "verify", "reset", "recover", "logout"].includes(
        b.action,
      )
    )
      return json(await account(b.action, b));
    const id = await identity();
    if (b.action === "reference") {
      await tx((db) => member(db, id, true));
      const year = z
        .number()
        .int()
        .min(1950)
        .max(new Date().getUTCFullYear())
        .parse(b.year);
      return json({ entries: await rosterFromYear(year) });
    }
    if (b.action === "sync") {
      const m = await tx((db) => member(db, id, true));
      return json(await sync(m, b.gp ? z.uuid().parse(b.gp) : undefined));
    }
    return json(await tx((db) => run(db, id, b)));
  } catch (e) {
    return problem(e);
  }
}
