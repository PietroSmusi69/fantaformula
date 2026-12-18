// Verifica opt-in delle fonti esterne su database usa e getta.
import assert from "node:assert/strict";
import { database } from "./support";
import { closePool } from "../src/db";
import { sync, importGP, rosterFromYear } from "../src/sync";
import { minimum, type GP } from "../src/game";
async function live() {
  const { client, stop } = await database(54841);
  try {
    await client.query(
      "insert into ff.seasons values(2025) on conflict do nothing; update ff.league set year=2025",
    );
    const r = await sync(null);
    console.log(r);
    const gp = (
      await client.query("select * from ff.gps where year=2025 and round=2")
    ).rows[0] as GP;
    assert.equal(gp.circuit, "shanghai");
    assert.equal(gp.qual, "2025-03-22T07:00:00.000Z");
    assert(gp.entries.length > 0, "Listino iniziale mancante");
    const base = await rosterFromYear(2025);
    assert((minimum(base).min ?? Infinity) < 100);
    console.log(
      "Jolpica · calendario, qualifica del GP Sprint e griglia di riferimento OK",
    );
    console.log(await importGP(gp, true));
    const { results } = (
      await client.query("select results from ff.gps where id=$1", [gp.id])
    ).rows[0] as GP;
    console.log(
      Object.fromEntries(Object.entries(results).map(([k, v]) => [k, v.value])),
    );
    assert.equal(results.q1?.value, "piastri");
    assert.equal(results.p1?.value, "piastri");
    assert.equal(results.team?.value, "mclaren");
    assert.equal(results.fast?.value, "norris");
    assert.equal(results.last?.value, "tsunoda");
    assert.equal(results.day?.value, "antonelli");
    console.log(
      "Jolpica e F1DB · corrispondenza e salvataggio su PostgreSQL OK",
    );
  } finally {
    await closePool();
    await stop();
  }
}
live().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
