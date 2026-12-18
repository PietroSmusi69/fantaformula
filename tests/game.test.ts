import test from "node:test";
import assert from "node:assert/strict";
import {
  check,
  minimum,
  score,
  slots,
  isClosed,
  type Results,
} from "../src/game";
import { calendar, parseSession, type Race, type Row } from "../src/providers";
import { picks, entries } from "./support";
const results: Results = Object.fromEntries(
  slots.map(([key]) => [key, { value: picks[key], source: "Test", at: "" }]),
);
test("Dieci esatte 56, secondo e terzo scambiati 41", () => {
  assert.equal(score(picks, entries, results).score, 56);
  assert.equal(
    score({ ...picks, p2: "c", p3: "b" }, entries, results).score,
    41,
  );
});
test("Da 54 provvisori a 56, ripetibile", () => {
  const r = { ...results, day: undefined };
  assert.equal(score(picks, entries, r).score, 54);
  for (let i = 0; i < 2; i++)
    assert.equal(score(picks, entries, { ...r, day: results.day }).score, 56);
});
test("Costi, duplicati, sostituzioni, prezzi specifici e fattibilità", () => {
  const a = entries.map((e) =>
    e.id === "a" ? { ...e, race: 16, prediction: 6 } : e,
  );
  assert.equal(
    check(a, 100, { p1: "a", q1: "a", fast: "a", day: "a" }).total,
    38,
  );
  assert.equal(check(entries, 100, picks).total, 100);
  assert.ok(check(entries, 100, picks).valid);
  const increased = entries.map((e) => (e.id === "a" ? { ...e, day: 11 } : e));
  assert.equal(check(increased, 100, picks).total, 101);
  assert.equal(check(increased, 100, picks).valid, false);
  for (const p of [{ p2: "a" }, { q2: "a" }, { last: "a" }, { p1: "z" }])
    assert.equal(check(entries, 100, { ...picks, ...p }).valid, false);
  assert.equal(
    check(
      entries.map((e) => (e.id === "a" ? { ...e, active: false } : e)),
      100,
      picks,
    ).valid,
    false,
  );
  assert.equal(minimum(entries).min, 100);
  assert.equal(
    minimum(entries.filter((e) => e.id !== "a" && e.id !== "b")).min,
    null,
  );
  assert.equal(minimum(entries.map((e) => ({ ...e, race: null }))).min, null);
  assert.ok(check(entries, 100, { ...picks, team: "blue" }).valid);
});
test("Blocco esatto e weekend Sprint", () => {
  const gp = calendar({
    Qualifying: { date: "2031-04-04", time: "12:00:00Z" },
    SprintQualifying: { date: "2031-04-03", time: "12:00:00Z" },
    Circuit: {},
  } as unknown as Race);
  const t = Date.parse(gp.qual!);
  assert.equal(new Date(t).getUTCDate(), 4);
  for (const ms of [-1, 0, 1])
    assert.equal(
      isClosed({ deadline: gp.qual, cancelled: false }, t + ms),
      ms >= 0,
    );
});
test("Ultimo ufficiale, ritirato classificato, NC, DSQ e caso ambiguo", () => {
  const row = (n: string, status: string, txt = n, laps = "55") =>
    ({
      position: n,
      positionText: txt,
      status,
      laps,
      Driver: { driverId: n },
      Constructor: { constructorId: "x" },
    }) as Row;
  const r = {
    Results: [
      row("5", "Disqualified", "D"),
      row("3", "Retired"),
      row("1", "Finished"),
      row("2", "Lapped"),
      row("6", "Did not start", "W"),
      row("4", "Not classified", "N"),
    ],
  } as Race;
  assert.equal(parseSession(r, false, "").changes.last?.value, "3");
  r.Results!.push(row("7", "Retired", "R", "54"));
  assert.equal(parseSession(r, false, "").changes.last?.value, null);
});
