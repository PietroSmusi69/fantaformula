import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { identity, storage } from "../../../src/auth";
import { ensure, member, tx, log, one, Failure } from "../../../src/db";
import { json, problem, sameSite } from "../../../src/http";
export async function POST(req: Request) {
  try {
    sameSite(req);
    const uid = await identity(),
      league = new URL(req.url).searchParams.has("league");
    const me = await tx((db) => member(db, uid, league));
    const buf = Buffer.from(await req.arrayBuffer());
    ensure(buf.length <= 2097152, "Il file supera 2 MB.");
    const file = sharp(buf, { limitInputPixels: 24000000, failOn: "error" });
    const info = await file.metadata().catch(() => {
      throw new Failure("Immagine non valida.");
    });
    ensure(
      ["jpeg", "png", "webp"].includes(info.format) &&
        (!info.pages || info.pages === 1),
      "Usa PNG, JPEG o WebP statico.",
    );
    const out = await file
      .rotate()
      .resize(384, 384, { fit: "contain", background: "#00000000" })
      .webp({ quality: 90 })
      .toBuffer();
    const path = randomUUID() + ".webp";
    await storage(path, out);
    await tx(async (db) => {
      const m = await member(db, uid, league);
      const old = league
        ? (
            await one<{ logo: string }>(
              db,
              "select logo from league for update",
            )
          ).logo
        : m.logo;
      if (league) await db.query("update league set logo=$1", [path]);
      else
        await db.query("update members set logo=$1 where id=$2", [path, uid]);
      await log(db, me, "Logo", old, path, league ? "Lega" : "Scuderia");
    });
    return json({ path });
  } catch (e) {
    return problem(e);
  }
}
export async function GET(req: Request) {
  try {
    const uid = await identity();
    const path = z
      .string()
      .regex(/^[0-9a-f-]{36}\.webp$/)
      .parse(new URL(req.url).searchParams.get("id"));
    await tx(async (db) => {
      await member(db, uid);
      ensure(
        await one(
          db,
          "select logo from members where logo=$1 union select logo from league where logo=$1",
          [path],
        ),
        "Logo non trovato.",
        404,
      );
    });
    const r = await storage(path);
    return new Response(r.body, {
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (e) {
    return problem(e);
  }
}
