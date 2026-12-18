import {
  calendar,
  grid,
  parseSession,
  matchAward,
  awards,
  type JData,
  type Race,
} from "./providers";
import { ensure, tx, getGP, one, log, Failure } from "./db";
import {
  pending,
  type GP,
  type Results,
  type Entry,
  type State,
  type Team,
} from "./game";
import { applyResults } from "./league";
const minute = 60000,
  hour = 60 * minute,
  day = 24 * hour,
  agent = { "User-Agent": "FantaF1Private/1.0.0" };
const root = "https://api.jolpi.ca/ergast/f1/";
async function cached<T>(key: string, ttl: number, loader: () => Promise<T>) {
  const hit = await tx((db) =>
    one<{ data: T }>(
      db,
      "select data from cache where key=$1 and fetched>now()-$2*interval '1 millisecond'",
      [key, ttl],
    ),
  );
  if (hit) return hit.data;
  const data = await loader();
  await tx((db) =>
    db.query(
      "insert into cache(key,data) values($1,$2) on conflict(key) do update set data=excluded.data,fetched=now()",
      [key, JSON.stringify(data)],
    ),
  );
  return data;
}
async function request(url: string) {
  if (url.startsWith(root)) {
    const paused = await tx((db) =>
      one<{ pause: boolean }>(
        db,
        "select cooldown>clock_timestamp() as pause from league",
      ),
    );
    ensure(!paused.pause, "Jolpica · pausa richiesta dalla fonte.");
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  const res = await fetch(url, {
    headers: agent,
    signal: AbortSignal.timeout(14000),
    cache: "no-store",
  });
  if (res.status === 429 && url.startsWith(root)) {
    const retry = res.headers.get("retry-after") || "1800";
    const seconds =
      Number(retry) ||
      Math.ceil((Date.parse(retry) - Date.now()) / 1000) ||
      1800;
    await tx((db) =>
      db.query("update league set cooldown=now()+$1*interval '1 second'", [
        Math.max(60, seconds),
      ]),
    );
  }
  ensure(
    res.ok,
    (url.startsWith(root) ? "Jolpica" : "F1DB") + " · HTTP " + res.status,
  );
  return res;
}
export function jol(path: string, ttl: number) {
  return cached<JData>(path, ttl, async () => {
    const data = (await (await request(root + path + ".json?limit=100")).json())
      .MRData;
    ensure(
      data && Number(data.total) <= 100,
      "Risposta Jolpica mancante o incompleta · " + path,
    );
    return data;
  });
}
export async function fetchAwards() {
  const release = await (
    await request("https://api.github.com/repos/f1db/f1db/releases/latest")
  ).json();
  const asset = release.assets.find(
    (a: { name: string }) => a.name === "f1db-json-splitted.zip",
  );
  ensure(
    asset?.browser_download_url?.startsWith(
      "https://github.com/f1db/f1db/releases/download/",
    ) && asset.size < 25000000,
    "Release F1DB non riconosciuta.",
  );
  return awards(
    new Uint8Array(
      await (await request(asset.browser_download_url)).arrayBuffer(),
    ),
  );
}
export async function rosterFromYear(year: number) {
  // La griglia di riferimento non viene mai pubblicata senza l'anteprima admin.
  const standing = await jol(year + "/driverstandings", 6 * hour);
  const current = standing.StandingsTable?.StandingsLists[0] as
    { round?: string } | undefined;
  ensure(
    current?.round,
    "Nessuna gara disponibile per questo anno. Scegli una stagione precedente.",
  );
  const rows = (await jol(year + "/" + current.round + "/results", 6 * hour))
    .RaceTable?.Races[0]?.Results;
  ensure(
    rows?.length,
    "Griglia non disponibile. Riprova dopo l’aggiornamento di Jolpica.",
  );
  return grid(
    rows.map((r) => r.Driver),
    Array.from(
      new Map(
        rows.map((r) => [r.Constructor.constructorId, r.Constructor]),
      ).values(),
    ),
    standing,
    rows,
  );
}
async function schedule(year: number, force: boolean) {
  const ttl = force ? 5 * minute : 6 * hour;
  const races = (await jol(String(year), ttl)).RaceTable?.Races ?? [];
  if (!races.length)
    return "Calendario assente. Aggiungi un GP manualmente o riprova.";
  let entries: Entry[] = [];
  try {
    const drivers =
      (await jol(year + "/drivers", ttl)).DriverTable?.Drivers ?? [];
    const teams =
      (await jol(year + "/constructors", ttl)).ConstructorTable?.Constructors ??
      [];
    const standings = await jol(year + "/driverstandings", ttl);
    const last = standings.StandingsTable?.StandingsLists[0] as
      { round?: string } | undefined;
    const latest = last?.round
      ? (await jol(year + "/" + last.round + "/results", ttl)).RaceTable
          ?.Races[0]?.Results
      : [];
    entries = grid(drivers, teams, standings, latest);
  } catch {
    /* Il calendario resta utilizzabile anche in assenza della griglia. */
  }
  return tx(async (db) => {
    const l = await one<State["league"]>(
      db,
      "select budget,year from league for update",
    );
    if (l.year !== year) return "Stagione cambiata.";
    let prior: Entry[] = entries,
      limit = l.budget;
    const warnings: string[] = [];
    if (
      !entries.length ||
      entries.some((e) => e.active && e.team === "da_assegnare")
    )
      warnings.push(
        "Griglia incompleta. Usa il listino per assegnare i costruttori o caricare una stagione di riferimento.",
      );
    for (const item of races) {
      const r = calendar(item);
      if (r.year !== year) continue;
      const old = await one<GP>(
        db,
        "select *,coalesce(cancelled or deadline<=clock_timestamp(),false) as closed from gps where year=$1 and circuit=$2 for update",
        [year, r.circuit],
      );
      if (!old) {
        await db.query(
          "insert into gps(year,round,circuit,name,track,qual,race,deadline,entries,budget) values($1,$2,$3,$4,$5,$6,$7,$6,$8,$9)",
          [
            year,
            r.round,
            r.circuit,
            r.name,
            r.track,
            r.qual,
            r.race,
            JSON.stringify(prior),
            limit,
          ],
        );
        await log(db, null, "Calendario · " + r.name, null, r, "Jolpica");
      } else {
        if (old.custom) {
          prior = old.entries;
          limit = old.budget;
        }
        if (old.closed || old.pinned) continue;
        const qual = r.qual || old.qual,
          race = r.race || old.race;
        if (qual && race && qual >= race) {
          warnings.push("Verifica orari · " + r.name);
          continue;
        }
        const changed =
          old.qual !== qual || old.race !== race || old.round !== r.round;
        const refresh =
          !old.custom &&
          !old.opened &&
          prior.length &&
          JSON.stringify(
            old.entries.map((e) => [e.id, e.name, e.team, e.active, e.race]),
          ) !==
            JSON.stringify(
              prior.map((e) => [e.id, e.name, e.team, e.active, e.race]),
            );
        if (changed || refresh) {
          await db.query(
            "update gps set qual=$2,deadline=$2,race=$3,round=$4,version=version+1,entries=$5,notice=$6 where id=$1",
            [
              old.id,
              qual,
              race,
              r.round,
              JSON.stringify(refresh ? prior : old.entries),
              old.opened ? "Orari aggiornati da Jolpica." : old.notice,
            ],
          );
          if (changed)
            await log(
              db,
              null,
              "Orari · " + r.name,
              { qual: old.qual, race: old.race },
              { qual, race },
              "Jolpica",
            );
        }
      }
    }
    const gone = (
      await db.query(
        "select name from gps where year=$1 and not pinned and not cancelled and not(circuit=any($2))",
        [year, races.map((r) => r.Circuit.circuitId)],
      )
    ).rows;
    for (const g of gone) {
      const note = "Verifica rinvio o cancellazione · " + g.name;
      warnings.push(note);
      await db.query(
        "update gps set warning=$3 where name=$1 and year=$2 and not cancelled",
        [g.name, year, note],
      );
    }
    await db.query("update league set calendar_at=now()");
    return warnings.join(" ");
  });
}
export async function importGP(g: GP, force: boolean) {
  const now = Date.now(),
    changes: Results = {},
    aliases: Record<string, string> = {},
    warnings: string[] = [];
  let race: Race | undefined;
  for (const qual of [true, false]) {
    const when = qual ? g.qual : g.race;
    if (!when || Date.parse(when) > now) continue;
    try {
      const r = (
        await jol(
          g.year + "/" + g.round + (qual ? "/qualifying" : "/results"),
          force ? 2 * minute : 20 * minute,
        )
      ).RaceTable?.Races[0];
      if (!r) continue;
      ensure(
        r.Circuit.circuitId === g.circuit &&
          +r.season === g.year &&
          +r.round === g.round,
        "Verifica circuito, anno e turno su Jolpica.",
      );
      if (!qual) race = r;
      const data = parseSession(r, qual, new Date().toISOString());
      Object.assign(changes, data.changes);
      Object.assign(aliases, data.aliases);
      warnings.push(...data.warnings);
    } catch (e) {
      warnings.push(message(e, "Jolpica"));
    }
  }
  if (g.race && Date.parse(g.race) < now && !g.results.day?.manual) {
    try {
      const list = await cached(
        "f1db-awards",
        force ? 10 * minute : 3 * hour,
        fetchAwards,
      );
      const id = matchAward(list, g, race?.Results ?? []);
      if (id)
        changes.day = {
          value: id,
          source: "F1DB",
          at: new Date().toISOString(),
        };
      else warnings.push("Pilota del giorno in attesa di verifica.");
    } catch (e) {
      warnings.push(message(e, "F1DB"));
    }
  }
  await tx(async (db) => {
    const fresh = await getGP(db, g.id);
    if (fresh.cancelled) return;
    await applyResults(db, fresh, changes, null, "Jolpica / F1DB", aliases);
    await db.query("update gps set checked=now(),warning=$2 where id=$1", [
      g.id,
      warnings.join(" "),
    ]);
  });
  return warnings.join(" ");
}
function message(e: unknown, source: string) {
  return e instanceof Failure
    ? e.message
    : source + " · errore di rete o di formato. Riprova.";
}
export async function sync(m: Team | null, target?: string) {
  const now = Date.now(),
    force = !!m;
  const league = await tx((db) =>
    one<State["league"] & { calendar_at: string }>(
      db,
      "update league set lease=now()+interval '130 seconds',last_call=now() where (lease is null or lease<now()) and (last_call is null or last_call<now()-interval '2 minutes') returning *",
    ),
  );
  ensure(
    league,
    "Sincronizzazione in corso o appena eseguita. Attendi due minuti.",
    429,
  );
  const notes: string[] = [];
  try {
    if (
      force ||
      !league.calendar_at ||
      now - Date.parse(league.calendar_at) >= 12 * hour
    ) {
      try {
        notes.push(await schedule(league.year, force));
      } catch (e) {
        notes.push(message(e, "Calendario"));
      }
    }
    const gps = await tx(
      async (db) =>
        (
          await db.query(
            `select * from gps where not cancelled and deadline<=clock_timestamp() and
  (id=$1 or (opened and race>now()-interval '60 days')) order by (id=$1) desc nulls last,checked asc nulls first,race desc`,
            [target ?? null],
          )
        ).rows as GP[],
    );
    const due = gps.filter((g) => {
      if (force && target === g.id) return true;
      const age = now - Date.parse(g.race!),
        elapsed = g.checked ? now - Date.parse(g.checked) : Infinity;
      return (
        elapsed >=
        (age < 2 * day
          ? 25 * minute
          : age < 8 * day
            ? 5 * hour
            : pending(g).length
              ? 23 * hour
              : 6 * day)
      );
    });
    for (const g of due.slice(0, 2)) {
      if (Date.now() - now > 70000) break;
      notes.push(await importGP(g, force));
    }
  } catch (e) {
    notes.push(message(e, "Risultati"));
  }
  const status =
    notes.filter(Boolean).join(" ") || "Controllo completato · Jolpica e F1DB";
  await tx(async (db) => {
    await db.query("update league set synced=now(),status=$1,lease=null", [
      status,
    ]);
    if (m || (notes.some(Boolean) && league.status !== status))
      await log(
        db,
        m,
        "Sincronizzazione",
        league.status,
        status,
        m ? "Richiesta manuale" : "Verifica automatica",
      );
    await db.query("delete from cache where fetched<now()-interval '14 days'");
  });
  return { status };
}
