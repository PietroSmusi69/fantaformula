import { unzipSync, strFromU8 } from "fflate";
import { seed, type GP, type Results, type Key, type Entry } from "./game";
export type Driver = {
  driverId: string;
  givenName: string;
  familyName: string;
  code?: string;
  dateOfBirth?: string;
};
type Constructor = { constructorId: string; name: string };
type Session = { date?: string; time?: string };
export type Row = {
  Driver: Driver;
  Constructor: Constructor;
  position: string;
  positionText?: string;
  status?: string;
  laps?: string;
  FastestLap?: { rank: string; Time?: { time: string } };
};
export type Race = Session & {
  season: string;
  round: string;
  raceName: string;
  Circuit: { circuitId: string; circuitName: string };
  Qualifying?: Session;
  Results?: Row[];
  QualifyingResults?: Row[];
};
export type JData = {
  RaceTable?: { Races: Race[] };
  DriverTable?: { Drivers: Driver[] };
  ConstructorTable?: { Constructors: Constructor[] };
  StandingsTable?: {
    StandingsLists: {
      DriverStandings: { Driver: Driver; Constructors: Constructor[] }[];
    }[];
  };
};
const iso = (s?: Session) =>
  s?.date && s.time ? new Date(s.date + "T" + s.time).toISOString() : null;
export function calendar(r: Race) {
  return {
    year: Number(r.season),
    round: Number(r.round),
    name: r.raceName,
    track: r.Circuit.circuitName,
    circuit: r.Circuit.circuitId,
    race: iso(r),
    qual: iso(r.Qualifying),
  };
}
const full = (d: Driver) => d.givenName + " " + d.familyName;
export function grid(
  drivers: Driver[],
  teams: Constructor[],
  standings: JData,
  latest: Row[] = [],
) {
  const order =
    standings.StandingsTable?.StandingsLists[0]?.DriverStandings ?? [];
  const result: Entry[] = [],
    associations = new Map<string, string>();
  for (const s of order)
    if (s.Constructors.length === 1)
      associations.set(s.Driver.driverId, s.Constructors[0].constructorId);
  for (const row of latest)
    associations.set(row.Driver.driverId, row.Constructor.constructorId);
  const ranked = [...drivers].sort((a, b) => {
    const pos = (x: Driver) => {
      const i = order.findIndex((s) => s.Driver.driverId === x.driverId);
      return i === -1 ? Infinity : i;
    };
    return pos(a) - pos(b);
  });
  const sortedTeams = Array.from(
    new Set([
      ...ranked.map((d) => associations.get(d.driverId)),
      ...teams.map((t) => t.constructorId),
    ]),
  ).filter((x) => !!x);
  for (const t of teams)
    result.push(
      seed(
        t.constructorId,
        t.name,
        "",
        Math.max(0, sortedTeams.indexOf(t.constructorId)),
        teams.length,
      ),
    );
  for (const [i, d] of ranked.entries()) {
    const team = associations.get(d.driverId);
    const e = seed(
      d.driverId,
      full(d),
      team || "da_assegnare",
      i,
      ranked.length,
      d.code,
    );
    if (latest.length && !latest.some((r) => r.Driver.driverId === d.driverId))
      e.active = false;
    result.push(e);
  }
  return result;
}
function unique<T>(xs: T[]) {
  return xs.length === 1 ? xs[0] : undefined;
}
export function parseSession(r: Race, qual: boolean, at: string) {
  const changes: Results = {},
    aliases: Record<string, string> = {},
    warnings: string[] = [];
  const rows = (qual ? r.QualifyingResults : r.Results) || [];
  if (!rows.length) return { changes, aliases, warnings };
  for (const x of rows) {
    aliases[x.Driver.driverId] = full(x.Driver);
    aliases[x.Constructor.constructorId] = x.Constructor.name;
  }
  const set = (k: Key, value?: string) => {
    changes[k] = { value: value ?? null, source: "Jolpica", at };
  };
  const excluded = (x: Row) =>
    /disqual|did not start|not classified|withdraw|excluded|did not qualify|non starter|^DSQ$|^DNS$|^NC$/i.test(
      x.status || "",
    );
  const ranked = rows.filter(
    (x) =>
      !excluded(x) &&
      /^\d+$/.test(x.position) &&
      Number(x.position) > 0 &&
      (qual || x.positionText === x.position),
  );
  for (const [i, k] of (qual
    ? (["q1", "q2", "q3"] as const)
    : (["p1", "p2", "p3"] as const)
  ).entries()) {
    const item = unique(ranked.filter((x) => Number(x.position) === i + 1));
    set(k, item?.Driver.driverId);
    if (k === "p1") set("team", item?.Constructor.constructorId);
  }
  if (!qual) {
    const fastest = unique(
      rows.filter(
        (x) =>
          x.FastestLap?.rank === "1" &&
          x.FastestLap.Time?.time &&
          !/disqual|excluded|^DSQ$/i.test(x.status || ""),
      ),
    );
    set("fast", fastest?.Driver.driverId);
    const max = Math.max(...ranked.map((x) => +x.position));
    const last = unique(ranked.filter((x) => +x.position === max));
    const laps = Number(ranked.find((x) => x.position === "1")?.laps);
    const uncertain = rows.some(
      (x) =>
        !excluded(x) &&
        !ranked.includes(x) &&
        (!x.positionText ||
          /^\d+$/.test(x.positionText) ||
          !["R", "D", "E", "N", "W", "F"].includes(x.positionText) ||
          (x.positionText === "R" &&
            (!laps || !x.laps || +x.laps >= Math.floor(laps * 0.9)))),
    );
    if (!last || uncertain || ranked.length !== max) {
      set("last");
      warnings.push(
        "Verifica l’ultimo classificato sulla graduatoria ufficiale.",
      );
    } else set("last", last.Driver.driverId);
  }
  return { changes, aliases, warnings };
}
type Award = {
  year: number;
  round: number;
  date: string;
  driverId: string;
  code: string;
  birth: string;
  name: string;
};
export function awards(bytes: Uint8Array) {
  const names = [
    "f1db-drivers.json",
    "f1db-races.json",
    "f1db-races-driver-of-the-day-results.json",
  ];
  const zip = unzipSync(bytes, {
    filter: (f) => names.includes(f.name) && f.originalSize < 15000000,
  });
  const read = (i: number) => JSON.parse(strFromU8(zip[names[i]]));
  const drivers: {
    id: string;
    abbreviation: string;
    dateOfBirth: string;
    name: string;
  }[] = read(0);
  const races: { id: number; year: number; round: number; date: string }[] =
    read(1);
  const votes: {
    raceId: number;
    year: number;
    round: number;
    positionNumber: number;
    driverId: string;
  }[] = read(2);
  const out: Award[] = [];
  for (const v of votes.filter((x) => x.positionNumber === 1)) {
    const race = races.find(
        (r) => r.id === v.raceId && r.year === v.year && r.round === v.round,
      ),
      d = drivers.find((x) => x.id === v.driverId);
    if (race && d)
      out.push({
        year: v.year,
        round: v.round,
        date: race.date,
        driverId: d.id,
        code: d.abbreviation,
        birth: d.dateOfBirth,
        name: d.name,
      });
  }
  return out;
}
const normalize = (s: string) =>
  s
    .normalize("NFD")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
export function matchAward(
  list: Award[],
  g: Pick<GP, "year" | "round" | "race" | "entries">,
  rows: Row[],
) {
  const a = unique(
    list.filter(
      (v) =>
        v.year === g.year &&
        v.round === g.round &&
        g.race?.slice(0, 10) === v.date,
    ),
  );
  if (!a) return;
  if (rows.length)
    return unique(
      rows.filter(
        ({ Driver: d }) =>
          d.dateOfBirth === a.birth &&
          (d.code === a.code || normalize(full(d)) === normalize(a.name)),
      ),
    )?.Driver.driverId;
  return unique(
    g.entries.filter((e) => e.team && normalize(e.name) === normalize(a.name)),
  )?.id;
}
