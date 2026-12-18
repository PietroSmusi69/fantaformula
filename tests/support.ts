import EmbeddedPostgres from "embedded-postgres";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { type Picks, seed } from "../src/game";
export const picks: Picks = {
  p1: "a",
  p2: "b",
  p3: "c",
  team: "red",
  q1: "a",
  q2: "b",
  q3: "c",
  fast: "a",
  last: "d",
  day: "a",
};
export const entries = [
  seed("red", "Rosso Corsa", "", 0, 2),
  seed("blue", "Onda Blu", "", 1, 2),
  ...["Anna", "Bruno", "Carlo", "Dario", "Elia"].map((n, i) =>
    seed(n[0].toLowerCase(), n, i % 2 ? "blue" : "red", i, 5),
  ),
].map((e) => ({ ...e, race: 10, qual: 10, prediction: 10 }));
export async function database(port: number) {
  const password = randomBytes(16).toString("hex");
  process.env.DATABASE_URL = `postgres://postgres:${password}@127.0.0.1:${port}/postgres`;
  const db = new EmbeddedPostgres({
    databaseDir: mkdtempSync(path.join(tmpdir(), "ff-test-")),
    port,
    postgresFlags: ["-c", "unix_socket_directories="],
    user: "postgres",
    password,
    persistent: false,
    autoRehydrateSymlinks: true,
    onLog: () => {},
    onError: console.error,
  });
  await db.initialise();
  await db.start();
  const client = db.getPgClient("postgres", "127.0.0.1");
  await client.connect();
  await client.query(
    `create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql as $$select null::uuid$$;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit int,allowed_mime_types text[]);create table storage.objects(bucket_id text);alter table storage.objects enable row level security;`,
  );
  for (const file of ["01_lega", "02_loghi"])
    await client.query(readFileSync("sql/" + file + ".sql", "utf-8"));
  return {
    client,
    stop: async () => {
      await client.end();
      await db.stop();
    },
  };
}
