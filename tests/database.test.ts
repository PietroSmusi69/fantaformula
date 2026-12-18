import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { database, entries, picks } from "./support";
import { join } from "../src/auth";
import { applyResults, run } from "../src/league";
import { closePool, getGP, tx } from "../src/db";
import { slots, type Results, type State } from "../src/game";

test("Lega privata su PostgreSQL vuoto", async (t) => {
  const { client, stop } = await database(54839);
  t.after(async () => {
    await closePool();
    await stop();
  });
  const [admin, one, two, extra] = Array.from({ length: 4 }, () =>
    randomUUID(),
  );
  const user = (id: string) => ({
    id,
    email: id + "@example.org",
    email_confirmed_at: new Date().toISOString(),
  });
  process.env.ADMIN_EMAIL = user(admin).email;
  const call = (uid: string, action: string, b: object = {}) =>
    tx((db) => run(db, uid, { ...b, action }));
  const read = (id = admin) => call(id, "state") as Promise<State>;
  for (const id of [admin, one, two, extra])
    await client.query("insert into auth.users values($1)", [id]);
  await t.test(
    "Verifica email, unico admin, inviti revocabili e limiti",
    async () => {
      await assert.rejects(
        join({ ...user(admin), email_confirmed_at: undefined }, ""),
      );
      await join(user(admin), "");
      await assert.rejects(join(user(extra), ""));
      const { code } = (await call(admin, "invite", { cap: 2, hours: 12 })) as {
        code: string;
      };
      await join(user(one), code);
      await join(user(two), code);
      await assert.rejects(join(user(extra), code));
      const next = (await call(admin, "invite", { cap: 2, hours: 48 })) as {
        code: string;
      };
      await call(admin, "revoke", { id: (await read()).invites[0].id });
      await assert.rejects(join(user(extra), next.code));
      await assert.rejects(
        call(one, "invite", { cap: 1, hours: 1 }),
        /riservata/,
      );
      await client.query("set role authenticated");
      await assert.rejects(
        client.query("select * from ff.tickets"),
        /permission denied/,
      );
      await client.query("reset role");
    },
  );
  await t.test(
    "SQL di programmazione con sostituti locali di Cron, Vault e pg_net",
    async () => {
      await client.query(`create schema vault;create schema cron;create schema net;
   create table vault.secrets(id uuid default gen_random_uuid(),name text unique,decrypted_secret text);
   create view vault.decrypted_secrets as select * from vault.secrets;
   create function vault.create_secret(text,text) returns void language sql as $$insert into vault.secrets(name,decrypted_secret) values($2,$1)$$;
   create function vault.update_secret(uuid,text) returns void language sql as $$update vault.secrets set decrypted_secret=$2 where id=$1$$;
   create table cron.job(label text primary key,period text,command text);
   create function cron.schedule(text,text,text) returns void language sql as $$insert into cron.job values($1,$2,$3) on conflict(label) do update set command=$3$$;
   create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds int) returns jsonb language sql as $$select $2$$;`);
      await client.query(
        readFileSync("sql/03_cron.sql", "utf8").replace(
          /^create extension.*$/gm,
          "",
        ),
      );
      process.env.SITE_URL = "https://example.org";
      process.env.CRON_SECRET = randomUUID();
      await call(admin, "schedule");
      process.env.CRON_SECRET = randomUUID();
      await call(admin, "schedule");
      const jobs = await client.query("select * from cron.job");
      assert.equal(jobs.rowCount, 1);
      assert.equal(jobs.rows[0].period, "*/30 * * * *");
      assert(!jobs.rows[0].command.includes(process.env.CRON_SECRET));
      const result = await client.query(jobs.rows[0].command);
      assert.equal(
        result.rows[0].http_post.Authorization,
        "Bearer " + process.env.CRON_SECRET,
      );
    },
  );
  for (const [i, uid] of [admin, one, two].entries())
    await call(uid, "profile", {
      manager: "Manager " + i,
      team: "Team " + i,
      color: "#fe1728",
    });
  const year = (await read()).year;
  const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString();
  const create = async (round: number) => {
    await call(admin, "event", {
      name: "GP " + round,
      round,
      track: "Test",
      circuit: "track" + round,
      year,
      qual: day(round * 2),
      race: day(round * 2 + 1),
      deadline: null,
      reason: "Calendario test",
    });
    return (await read()).gps.find((g) => g.round === round)!.id;
  };
  const prices = async (gp: string, rows: typeof entries, limit = 100) => {
    const version = (await read()).gps.find((g) => g.id === gp)!.version;
    const p = {
      gp,
      version,
      entries: rows,
      budget: limit,
      open: true,
      reason: "Aggiornamento",
    };
    const r = (await call(admin, "preview", p)) as {
      proof: string;
      invalid: number;
    };
    await call(admin, "prices", { ...p, proof: r.proof });
    return r;
  };
  const gp = await create(1);
  await assert.rejects(prices(gp, entries, 99), /insufficiente/);
  await prices(gp, entries);
  const payload = { gp, picks, total: 100, version: 2 };
  await t.test(
    "Consegne private, ricevuta persistente, bozza indipendente e nessuna fuga all’admin",
    async () => {
      await call(one, "confirm", payload);
      await call(one, "draft", { gp, picks: { p1: "b" } });
      await assert.rejects(
        call(two, "confirm", { ...payload, picks: { ...picks, p2: "a" } }),
      );
      const mine = (await read(one)).tickets[0];
      assert.deepEqual(mine.choices, picks);
      assert.deepEqual(mine.draft, { p1: "b" });
      for (const uid of [admin, two]) {
        const ticket = (await read(uid)).tickets[0];
        assert.equal(ticket.valid, true);
        for (const k of [
          "choices",
          "draft",
          "issued",
          "details",
          "cost",
          "score",
        ] as const)
          assert.equal(ticket[k], null);
      }
      await call(admin, "confirm", payload);
      await call(two, "confirm", payload);
    },
  );
  await t.test(
    "Cambio prezzi, riconferma, versione obsoleta, sostituzione e listino successivo",
    async () => {
      const changed = entries.map((e) =>
        e.id === "a" ? { ...e, day: 11 } : e,
      );
      assert.equal((await prices(gp, changed)).invalid, 3);
      assert.equal((await read(one)).tickets[0].valid, false);
      await assert.rejects(call(one, "confirm", payload), /101/);
      await assert.rejects(
        call(one, "confirm", { ...payload, total: 101, version: 3 }),
        /Budget/,
      );
      await prices(gp, entries);
      await call(one, "confirm", { ...payload, version: 4 });
      const next = await create(2);
      const modified = entries.map((e) =>
        e.id === "a" ? { ...e, active: false } : e,
      );
      await prices(next, modified);
      await assert.rejects(
        call(two, "confirm", { ...payload, gp: next, version: 2, total: 60 }),
      );
      assert.equal(
        (await read()).gps[0].entries.find((e) => e.id === "a")?.active,
        true,
      );
    },
  );
  await client.query(
    "update ff.gps set deadline=now()-interval '1 minute' where id=$1",
    [gp],
  );
  await t.test(
    "Blocco lato server, privacy bozza e storico immutabile",
    async () => {
      await assert.rejects(
        call(one, "confirm", { ...payload, version: 4 }),
        /Scadenza/,
      );
      await assert.rejects(call(one, "draft", payload));
      await assert.rejects(
        client.query("update ff.gps set deadline=qual where id=$1", [gp]),
        /GP_CLOSED/,
      );
      const tv = (await read(two)).tickets.find((t) => t.member === one)!;
      assert.deepEqual(tv.choices, picks);
      assert.equal(tv.draft, null);
    },
  );
  const results: Results = Object.fromEntries(
    slots.map(([key]) => [
      key,
      { value: picks[key], source: "Jolpica", at: day(0) },
    ]),
  );
  const apply = (r: Results) =>
    tx(async (db) => applyResults(db, await getGP(db, gp), r, null, "Test"));
  const points = async () =>
    (await read(one)).tickets.find((t) => t.member === one)!.score;
  await t.test(
    "54 a 56, idempotenza, rettifica isolata del vincitore e protezione manuale",
    async () => {
      await apply({ ...results, day: undefined });
      assert.equal(await points(), 54);
      await apply(results);
      await apply(results);
      assert.equal(await points(), 56);
      const old = (await read()).gps[1];
      await call(admin, "correct", {
        gp,
        version: 4,
        key: "p1",
        mode: "manual",
        value: "b",
        reason: "Rettifica ufficiale",
      });
      await apply(results);
      const gps = (await read()).gps;
      assert.equal(gps[0].results.p1?.value, "b");
      assert.equal(gps[0].results.team?.value, "blue");
      assert.equal(gps[0].results.p2?.value, "a");
      assert.equal(await points(), 16);
      assert.deepEqual(old, gps[1]);
      await call(admin, "correct", {
        gp,
        version: 5,
        key: "p1",
        mode: "auto",
        reason: "Ritorno alle fonti",
      });
      await call(admin, "correct", {
        gp,
        version: 6,
        key: "p2",
        mode: "auto",
        reason: "Ritorno alle fonti",
      });
      await apply(results);
      assert.equal(await points(), 56);
      await call(admin, "session", {
        gp,
        version: 7,
        scope: "qual",
        reason: "Sessione annullata",
      });
      await apply(results);
      assert.equal(await points(), 50);
      await call(admin, "suspend", { id: one, reason: "Sospensione di prova" });
      await assert.rejects(read(one));
      assert.equal(
        (await read()).tickets.find((t) => t.member === one)!.score,
        50,
      );
    },
  );
});
