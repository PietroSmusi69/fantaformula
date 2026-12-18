import { randomBytes } from "node:crypto";
import { z } from "zod";
import {
  check,
  minimum,
  slots,
  score,
  byId,
  type GP,
  type Results,
  type State,
  type Team,
  type Ticket,
  type Key,
  type Picks,
} from "./game";
import { ensure, env, getGP, log, member, one, type DB } from "./db";
import { digest } from "./auth";

const year = z.number().int().min(1950).max(2200),
  budget = z.number().int().min(1).max(99999);
const id = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,70}$/)
  .refine((v) => !(v in Object.prototype));
const name = z.string().trim().min(2).max(100);
const money = z.number().int().min(0).max(99999).nullish();
const roster = z
  .array(
    z.object({
      id,
      name,
      team: z.union([id, z.literal("")]),
      code: z.string().max(10).optional(),
      active: z.boolean(),
      race: money,
      qual: money,
      prediction: money,
      fast: money,
      last: money,
      day: money,
    }),
  )
  .max(500);
const keys = z.enum(slots.map((s) => s[0]));
const formation = z.partialRecord(keys, id);
const time = z.iso.datetime().nullable();
export async function state(db: DB, me: Team, y?: unknown): Promise<State> {
  const league = await one<State["league"]>(
    db,
    "select name,logo,year,budget,synced,status,scheduled from league",
  );
  const selected = y ? year.parse(y) : league.year;
  const years = (
    await db.query("select year from seasons order by year desc")
  ).rows.map((r) => r.year);
  const now = (
    await one<{ now: string }>(db, "select clock_timestamp() as now")
  ).now;
  const gps = (
    await db.query(
      "select *,array(select member from participants where gp=gps.id) as participants,coalesce(cancelled or deadline<=$2,false) as closed from gps where year=$1 order by race nulls last,round",
      [selected, now],
    )
  ).rows;
  const members = (
    await db.query(
      "select id,admin,suspended,team,manager,color,logo from members order by joined",
    )
  ).rows;
  // Solo lo stato di consegna è pubblico prima del blocco. Le bozze non escono mai dal profilo.
  const tickets = (
    await db.query(
      `select gp,member,valid,
 case when member=$1 then draft end as draft,
 case when member=$1 or (valid and deadline<=$2) then choices end as choices,
 case when member=$1 then issued end as issued,case when member=$1 then cost end as cost,
 case when valid and deadline<=$2 then score end as score,
 case when valid and deadline<=$2 then details end as details
 from tickets join gps on gps.id=gp where year=$3 and (member=$1 or valid)`,
      [me.id, now, selected],
    )
  ).rows;
  const invites = me.admin
    ? (
        await db.query(
          "select id,uses,cap,expires,revoked from invites order by expires desc",
        )
      ).rows
    : [];
  const logs = me.admin
    ? (await db.query("select * from logs order by id desc limit 80")).rows
    : [];
  return {
    now,
    me,
    league,
    year: selected,
    years,
    gps,
    members,
    tickets,
    invites,
    logs,
  };
}
export async function recalc(db: DB, g: GP) {
  const tickets = (
    await db.query("select * from tickets where gp=$1 and valid", [g.id])
  ).rows as Ticket[];
  for (const t of tickets) {
    const res = score(t.choices!, g.entries, g.results);
    await db.query(
      "update tickets set details=$3,score=$4 where gp=$1 and member=$2",
      [g.id, t.member, JSON.stringify(res.details), res.score],
    );
  }
}
export async function applyResults(
  db: DB,
  g: GP,
  changes: Results,
  m: Team | null,
  reason: string,
  aliases: Record<string, string> = {},
) {
  ensure(g.closed && !g.cancelled, "Risultati disponibili dopo il blocco.");
  const r = { ...g.results };
  for (const [key, item] of Object.entries(changes)) {
    const k = key as Key,
      old = r[k];
    if (!m && old?.manual) continue;
    if (!item) {
      delete r[k];
      continue;
    }
    if (
      old &&
      old.source === item.source &&
      old.value === item.value &&
      !!old.void === !!item.void &&
      !!old.manual === !!item.manual
    )
      continue;
    r[k] = item;
  }
  const changed = JSON.stringify(g.results) !== JSON.stringify(r);
  if (changed || Object.keys(aliases).length)
    await db.query(
      "update gps set results=$2,aliases=aliases||$3::jsonb where id=$1",
      [g.id, r, aliases],
    );
  if (changed) {
    await log(db, m, "Risultati · " + g.name, g.results, r, reason);
    await recalc(db, { ...g, results: r });
  }
}
async function prices(db: DB, m: Team, g: GP, b: Record<string, unknown>) {
  ensure(!g.closed, "Listino bloccato.");
  const entries = roster.parse(b.entries),
    limit = budget.parse(b.budget);
  ensure(
    new Set(entries.map((e) => e.id)).size === entries.length,
    "Identificativi duplicati.",
  );
  for (const old of g.entries)
    if (g.opened) {
      const e = byId(entries, old.id);
      ensure(
        e && e.name === old.name && !!e.team === !!old.team,
        "Con il GP aperto puoi disattivare una voce e aggiungere un nuovo ID.",
      );
    }
  const { min, issues } = minimum(entries);
  ensure(min != null, issues.join(" · "));
  ensure(min <= limit, "Budget insufficiente. Minimo " + min + ".");
  const tickets = (
    await db.query(
      "select * from tickets where gp=$1 and valid order by member",
      [g.id],
    )
  ).rows as Ticket[];
  const updates = tickets.map((t) => ({
    ...check(entries, limit, t.choices!),
    member: t.member,
    issued: t.issued,
  }));
  const invalid = updates.filter((t) => !t.valid).length;
  const proof = digest(
    JSON.stringify([g.version, entries, limit, updates.map((t) => t.issued)]),
  );
  if (b.action === "preview")
    return { proof, invalid, count: updates.length, min };
  ensure(b.proof === proof, "Situazione cambiata. Ripeti l’anteprima.", 409);
  const reason = name.parse(b.reason);
  const opened = g.opened || b.open === true;
  if (opened)
    ensure(
      g.qual && g.race && g.deadline && Date.parse(g.deadline) > Date.now(),
      "Completa prima calendario e scadenza.",
    );
  const notice = g.opened ? "Listino aggiornato · " + reason : "";
  await db.query(
    "update gps set opened=$2,budget=$3,entries=$4,custom=true,version=version+1,notice=$5 where id=$1",
    [g.id, opened, limit, JSON.stringify(entries), notice],
  );
  for (const t of updates)
    await db.query(
      "update tickets set valid=$3,cost=$4 where gp=$1 and member=$2",
      [g.id, t.member, t.valid, t.total],
    );
  await recalc(db, { ...g, entries });
  await db.query(
    `update gps set entries=$3,budget=$4,version=version+1 where year=$1 and round>$2 and not opened and not custom and not cancelled and (deadline is null or deadline>clock_timestamp()) and round<coalesce((select min(round) from gps where year=$1 and round>$2 and custom),2147483647)`,
    [g.year, g.round, JSON.stringify(entries), limit],
  );
  await log(
    db,
    m,
    "Listino · " + g.name,
    { entries: g.entries, budget: g.budget, opened: g.opened },
    { entries, budget: limit, opened, invalid },
    reason,
  );
  return {};
}
async function event(db: DB, m: Team, b: Record<string, unknown>) {
  const old = b.gp ? await getGP(db, z.uuid().parse(b.gp)) : null;
  ensure(!old?.closed, "GP bloccato.");
  if (old)
    ensure(
      old.version === b.version,
      "Il GP è cambiato. Aggiorna la pagina.",
      409,
    );
  const v = z
    .object({
      year,
      round: z.number().int().min(1).max(9999),
      name,
      track: name,
      circuit: id,
      race: time,
      qual: time,
      deadline: time,
    })
    .parse(b);
  ensure(
    !v.qual || !v.race || v.qual < v.race,
    "La qualifica deve precedere la gara.",
  );
  v.deadline = v.deadline || v.qual;
  ensure(
    !v.deadline ||
      (!!v.qual && v.deadline <= v.qual && Date.parse(v.deadline) > Date.now()),
    "Scadenza futura entro l’inizio della qualifica.",
  );
  if (old) {
    ensure(
      !old.opened ||
        (v.race && v.qual && v.deadline && v.circuit === old.circuit),
      "Mantieni circuito e orari del GP aperto.",
    );
    await db.query(
      "update gps set round=$2,name=$3,track=$4,circuit=$5,race=$6,qual=$7,deadline=$8,pinned=true,version=version+1,notice=$9 where id=$1",
      [
        old.id,
        v.round,
        v.name,
        v.track,
        v.circuit,
        v.race,
        v.qual,
        v.deadline,
        old.opened ? "Orari aggiornati · controlla la scadenza." : "",
      ],
    );
  } else {
    const prev = await one<GP>(
      db,
      "select * from gps where year=$1 and round<$2 order by round desc limit 1",
      [v.year, v.round],
    );
    const base = await one<{ budget: number; year: number }>(
      db,
      "select budget,year from league",
    );
    ensure(base.year === v.year, "Seleziona la stagione attiva.");
    await db.query(
      "insert into gps(year,round,name,track,circuit,race,qual,deadline,pinned,budget,entries) values($1,$2,$3,$4,$5,$6,$7,$8,true,$9,$10)",
      [
        v.year,
        v.round,
        v.name,
        v.track,
        v.circuit,
        v.race,
        v.qual,
        v.deadline,
        prev?.budget ?? base.budget,
        JSON.stringify(prev?.entries ?? []),
      ],
    );
  }
  await log(db, m, "Calendario · " + v.name, old, v, name.parse(b.reason));
  return {};
}
export async function run(db: DB, uid: string, b: Record<string, unknown>) {
  const action = z.string().parse(b.action);
  const me = await member(
    db,
    uid,
    !["state", "profile", "draft", "confirm"].includes(action),
  );
  if (action === "state") return state(db, me, b.year);
  if (action === "profile") {
    const p = z
      .object({
        team: name.max(42),
        manager: name.max(38),
        color: z.string().regex(/^#[0-9a-f]{6}$/i),
      })
      .parse(b);
    await db.query(
      "update members set team=$2,manager=$3,color=$4,logo=case when $5 then null else logo end where id=$1",
      [uid, p.team, p.manager, p.color, b.remove === true],
    );
    await log(db, me, "Profilo", me, p, "Modifica personale");
    return {};
  }
  if (action === "invite") {
    const code = randomBytes(16).toString("hex");
    const cap = budget.max(500).parse(b.cap),
      hours = budget.max(8760).parse(b.hours);
    const inv = await one(
      db,
      "insert into invites(digest,cap,expires) values($1,$2,now()+$3*interval '1 hour') returning id,expires,cap",
      [digest(code), cap, hours],
    );
    await log(db, me, "Invito", null, inv, "Creazione codice");
    return { code };
  }
  if (action === "revoke") {
    const r = await one(
      db,
      "update invites set revoked=true where id=$1 and not revoked returning id",
      [z.uuid().parse(b.id)],
    );
    ensure(r, "Invito già revocato.");
    await log(db, me, "Revoca", r, null, "Revoca invito");
    return {};
  }
  if (action === "suspend") {
    const r = await one<Team>(
      db,
      "update members set suspended=not suspended where id=$1 and not admin returning *",
      [z.uuid().parse(b.id)],
    );
    ensure(r, "Utente non disponibile.");
    await log(
      db,
      me,
      "Sospensione · " + r.team,
      !r.suspended,
      r.suspended,
      name.parse(b.reason),
    );
    return {};
  }
  if (action === "settings") {
    const old = await one<State["league"]>(
      db,
      "select name,year,budget,logo from league for update",
    );
    const v = z.object({ name: name.max(50), year, budget }).parse(b);
    await db.query("insert into seasons values($1) on conflict do nothing", [
      v.year,
    ]);
    await db.query(
      "update league set name=$1,year=$2,budget=$3,calendar_at=case when year=$2 then calendar_at end,logo=case when $4 then null else logo end",
      [v.name, v.year, v.budget, b.remove === true],
    );
    if (old.budget !== v.budget)
      await db.query(
        "update gps set budget=$2,version=version+1 where year=$1 and not opened and not cancelled and (deadline is null or deadline>clock_timestamp())",
        [v.year, v.budget],
      );
    await log(db, me, "Impostazioni", old, v, name.parse(b.reason));
    return {};
  }
  if (action === "schedule") {
    const url = new URL(env("SITE_URL"));
    ensure(
      url.protocol === "https:" && env("CRON_SECRET").length >= 32,
      "Verifica SITE_URL e CRON_SECRET.",
    );
    await db.query("select ff.schedule_site($1,$2)", [
      url.origin,
      env("CRON_SECRET"),
    ]);
    await log(db, me, "Cron", null, url.origin, "Intervallo di 30 minuti");
    return {};
  }
  if (action === "event") return event(db, me, b);
  const g = await getGP(db, z.uuid().parse(b.gp));
  if (action === "draft" || action === "confirm") {
    ensure(
      me.team && g.opened && !g.closed,
      "Scadenza superata o GP non aperto.",
    );
    await db.query(
      "insert into participants values($1,$2) on conflict do nothing",
      [g.id, uid],
    );
    const p: Picks = formation.parse(b.picks);
    if (action === "draft") {
      await db.query(
        "insert into tickets(gp,member,draft) values($1,$2,$3) on conflict(gp,member) do update set draft=excluded.draft",
        [g.id, uid, p],
      );
      return {};
    }
    const c = check(g.entries, g.budget, p);
    ensure(
      b.version === g.version && c.total === b.total,
      "Listino modificato. Nuovo totale " +
        c.total +
        " cr. Controlla e conferma di nuovo.",
      409,
    );
    ensure(
      c.valid,
      c.total > g.budget
        ? "Budget superato."
        : "Correggi le scelte evidenziate.",
    );
    const res = score(p, g.entries, {});
    return one<Ticket>(
      db,
      `insert into tickets(gp,member,draft,choices,issued,valid,cost,details) values($1,$2,$3,$3,clock_timestamp(),true,$4,$5)
  on conflict(gp,member) do update set draft=excluded.draft,choices=excluded.choices,issued=excluded.issued,valid=true,cost=excluded.cost,details=excluded.details returning *`,
      [g.id, uid, p, c.total, JSON.stringify(res.details)],
    );
  }
  ensure(g.version === b.version, "GP modificato. Aggiorna i dati.", 409);
  if (action === "prices" || action === "preview") return prices(db, me, g, b);
  if (action === "cancel") {
    ensure(!g.cancelled, "GP già annullato.");
    await db.query(
      "update gps set cancelled=true,version=version+1 where id=$1",
      [g.id],
    );
    await log(
      db,
      me,
      "GP annullato · " + g.name,
      false,
      true,
      name.parse(b.reason),
    );
    return {};
  }
  if (action === "recalc") {
    await recalc(db, g);
    await log(db, me, "Ricalcolo", null, g.name, "Ricalcolo dal dettaglio");
    return {};
  }
  if (action === "session") {
    const scope = z.enum(["race", "qual"]).parse(b.scope);
    const changes: Results = {};
    for (const [k, , , group] of slots)
      if ((scope === "qual") === (group === "qual"))
        changes[k] = {
          value: null,
          source: "Admin",
          manual: true,
          at: new Date().toISOString(),
          void: true,
        };
    await applyResults(db, g, changes, me, name.parse(b.reason));
    await db.query("update gps set version=version+1 where id=$1", [g.id]);
    return {};
  }
  ensure(action === "correct", "Azione non riconosciuta.");
  const k = keys.parse(b.key),
    mode = z.enum(["auto", "void", "manual"]).parse(b.mode);
  const value = mode === "manual" ? id.parse(b.value) : null;
  const e = byId(g.entries, value ?? "");
  if (value)
    ensure(
      (e && Boolean(e.team) !== (k === "team")) || g.aliases[value],
      "Risultato non disponibile.",
    );
  const changes: Results = {};
  function change(key: Key, v: string | null) {
    changes[key] =
      mode === "auto"
        ? undefined
        : {
            value: v,
            source: "Admin",
            manual: true,
            at: new Date().toISOString(),
            void: mode === "void",
          };
  }
  change(k, value);
  if (k === "p1") {
    const constructor = value ? e?.team || id.parse(b.constructorId) : null;
    ensure(
      !constructor ||
        g.entries.some((x) => x.id === constructor && !x.team) ||
        g.aliases[constructor],
      "Indica il costruttore del vincitore.",
    );
    change("team", constructor);
    if (value)
      for (const other of ["p2", "p3"] as const)
        if (g.results[other]?.value === value)
          change(other, g.results.p1?.value ?? null);
  }
  if (value && ["p2", "p3", "last", "q1", "q2", "q3"].includes(k)) {
    const group: Key[] = k.startsWith("q")
      ? ["q1", "q2", "q3"]
      : ["p1", "p2", "p3", "last"];
    for (const x of group)
      if (x !== k && g.results[x]?.value === value) {
        ensure(x !== "p1", "Correggi prima il vincitore.");
        change(x, g.results[k]?.value ?? null);
      }
  }
  if (k === "team" && value && g.results.p1?.value) {
    const team = byId(g.entries, g.results.p1.value)?.team;
    ensure(
      !team || team === value,
      "Correggi il vincitore per aggiornare il costruttore.",
    );
  }
  await applyResults(db, g, changes, me, name.parse(b.reason));
  await db.query("update gps set version=version+1,checked=null where id=$1", [
    g.id,
  ]);
  return {};
}
