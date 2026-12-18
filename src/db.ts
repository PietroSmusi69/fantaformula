import { rootCertificates } from "node:tls";
import { Pool, types, type PoolClient } from "pg";
import type { GP, Team } from "./game";
types.setTypeParser(1184, (s) => new Date(s).toISOString());
export class Failure extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export function ensure(ok: unknown, msg: string, code = 400): asserts ok {
  if (!ok) throw new Failure(msg, code);
}
export function env(name: string) {
  const s = process.env[name]?.trim();
  ensure(s, "Configurazione mancante · " + name, 503);
  return s;
}
let pool: Pool | undefined;
export type DB = PoolClient;
export async function tx<T>(fn: (db: DB) => Promise<T>) {
  const url = env("DATABASE_URL");
  const ca = process.env.DATABASE_CA?.replaceAll("\\n", "\n");
  if (!pool) {
    pool = new Pool({
      connectionString: url,
      max: 3,
      idleTimeoutMillis: 5000,
      connectionTimeoutMillis: 10000,
      ssl: ["127.0.0.1", "localhost"].includes(new URL(url).hostname)
        ? false
        : {
            rejectUnauthorized: true,
            ...(ca ? { ca: [...rootCertificates, ca] } : {}),
          },
    });
    pool.on("error", () =>
      console.warn("Connessione inattiva chiusa dal database."),
    );
  }
  const db = await pool.connect();
  try {
    await db.query("begin");
    await db.query("set local search_path=ff,pg_catalog");
    const r = await fn(db);
    await db.query("commit");
    return r;
  } catch (e) {
    await db.query("rollback");
    throw e;
  } finally {
    db.release();
  }
}
export async function one<T>(db: DB, q: string, args: unknown[] = []) {
  return (await db.query(q, args)).rows[0] as T;
}
export async function getGP(db: DB, id: string) {
  const g = await one<GP>(
    db,
    "select *,coalesce(cancelled or deadline<=clock_timestamp(),false) as closed from gps where id=$1 for update",
    [id],
  );
  ensure(g, "GP inesistente.", 404);
  return g;
}
export async function member(db: DB, id: string, admin = false) {
  const m = await one<Team>(db, "select * from members where id=$1 for share", [
    id,
  ]);
  ensure(m && !m.suspended, "Non hai accesso alla lega.", 403);
  ensure(!admin || m.admin, "Area riservata all’amministratore.", 403);
  return m;
}
export async function log(
  db: DB,
  m: Team | null,
  action: string,
  before: unknown,
  after: unknown,
  reason = "Aggiornamento della lega",
) {
  await db.query(
    "insert into logs(actor,action,reason,before,after) values($1,$2,$3,$4,$5)",
    [
      m ? m.manager || m.id : "Sincronizzazione",
      action,
      reason,
      JSON.stringify(before),
      JSON.stringify(after),
    ],
  );
}
export async function closePool() {
  await pool?.end();
  pool = undefined;
}
