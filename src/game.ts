export const slots = [
  ["p1", "1° classificato", 15, "race"],
  ["p2", "2° classificato", 10, "race"],
  ["p3", "3° classificato", 5, "race"],
  ["team", "Costruttore vincente", 15, "race"],
  ["q1", "1° in qualifica", 2, "qual"],
  ["q2", "2° in qualifica", 2, "qual"],
  ["q3", "3° in qualifica", 2, "qual"],
  ["fast", "Giro veloce", 2, "prediction"],
  ["last", "Ultimo classificato", 1, "prediction"],
  ["day", "Pilota del giorno", 2, "prediction"],
] as const;
export const sections = [
  ["Gara", 0, 4],
  ["Qualifica", 4, 7],
  ["Prediction", 7, 10],
] as const;
export type Key = (typeof slots)[number][0];
export type Prices = "race" | "qual" | "prediction" | "fast" | "last" | "day";
export type Entry = {
  id: string;
  name: string;
  team: string;
  code?: string;
  active: boolean;
} & Partial<Record<Prices, number | null>>;
export type Picks = Partial<Record<Key, string>>;
export type Results = Partial<
  Record<
    Key,
    {
      value: string | null;
      source: string;
      manual?: boolean;
      void?: boolean;
      at: string;
    }
  >
>;
export type Detail = {
  key: Key;
  choice: string;
  result: string | null;
  cost: number;
  points: number;
};
export type GP = {
  id: string;
  year: number;
  round: number;
  name: string;
  track: string;
  circuit: string;
  race: string | null;
  qual: string | null;
  deadline: string | null;
  opened: boolean;
  cancelled: boolean;
  custom: boolean;
  pinned: boolean;
  budget: number;
  version: number;
  entries: Entry[];
  results: Results;
  notice: string;
  checked: string | null;
  warning: string;
  closed: boolean;
  participants?: string[];
  aliases: Record<string, string>;
};
export type Team = {
  id: string;
  team: string | null;
  manager: string;
  color: string;
  logo: string | null;
  admin: boolean;
  suspended: boolean;
};
export type Ticket = {
  gp: string;
  member: string;
  valid: boolean;
  draft?: Picks;
  choices?: Picks;
  issued?: string;
  cost?: number;
  score?: number;
  details?: Detail[];
};
export type State = {
  now: string;
  me: Team;
  league: {
    name: string;
    logo: string | null;
    year: number;
    budget: number;
    synced: string | null;
    status: string;
    scheduled: boolean;
  };
  years: number[];
  year: number;
  gps: GP[];
  members: Team[];
  tickets: Ticket[];
  invites: {
    id: string;
    uses: number;
    cap: number;
    expires: string;
    revoked: boolean;
  }[];
  logs: {
    at: string;
    actor: string;
    action: string;
    reason: string;
    before: unknown;
    after: unknown;
  }[];
};
export const isClosed = (gp: Pick<GP, "deadline" | "cancelled">, now: number) =>
  gp.cancelled || (!!gp.deadline && Date.parse(gp.deadline) <= now);
export const byId = (entries: Entry[], id?: string) =>
  entries.find((e) => e.id === id);
export function price(e: Entry, slot: (typeof slots)[number]) {
  const [k, , , group] = slot;
  return group === "prediction"
    ? (e[k as "fast" | "last" | "day"] ?? e.prediction)
    : e[group];
}
export function check(entries: Entry[], budget: number, picks: Picks) {
  const errors: Picks = {};
  const costs = slots.map((s, i) => {
    const k = s[0],
      id = picks[k],
      e = byId(entries, id);
    if (!id) errors[k] = "Scegli una voce.";
    else if (!e?.active || Boolean(e.team) === (k === "team"))
      errors[k] = "Indisponibile. Scegli un sostituto.";
    else if (price(e, s) == null)
      errors[k] = "Prezzo mancante. Avvisa l’amministratore.";
    else if (
      (i < 3 || k === "last") &&
      slots.slice(0, 3).some(([x]) => x !== k && picks[x] === id)
    )
      errors[k] = "Usa piloti diversi per podio e ultimo.";
    else if (
      i >= 4 &&
      i < 7 &&
      slots.slice(4, 7).some(([x]) => x !== k && picks[x] === id)
    )
      errors[k] = "Scegli tre piloti diversi in qualifica.";
    return e?.active ? (price(e, s) ?? 0) : 0;
  });
  const total = costs.reduce((a, b) => a + b, 0);
  return {
    costs,
    total,
    errors,
    valid: !Object.keys(errors).length && total <= budget,
  };
}
export function minimum(entries: Entry[]) {
  const d = entries.filter((e) => e.active && e.team),
    c = entries.filter((e) => e.active && !e.team);
  const issues: string[] = [];
  if (d.length < 4 || !c.length)
    issues.push("Servono almeno 4 piloti e 1 costruttore.");
  for (const e of [...d, ...c]) {
    if (e.team && !c.some((t) => t.id === e.team))
      issues.push(e.name + " · assegna un costruttore disponibile");
    for (const [k, l] of [
      ["race", "Gara"],
      ["qual", "Qualifica"],
      ["prediction", "Prediction"],
    ] as const) {
      if ((e.team || k === "race") && e[k] == null)
        issues.push(e.name + " · manca " + l);
    }
  }
  if (issues.length) return { min: null, issues };
  const sum3 = (a: Entry[], k: Prices) =>
    a
      .map((e) => e[k]!)
      .sort((x, y) => x - y)
      .slice(0, 3)
      .reduce((x, y) => x + y);
  // Per ciascun possibile ultimo, scegli il podio più economico fra gli altri.
  const race = Math.min(
    ...d.map(
      (e) =>
        price(e, slots[8])! +
        sum3(
          d.filter((x) => x !== e),
          "race",
        ),
    ),
  );
  const cheapest = (a: Entry[], i: number) =>
    Math.min(...a.map((e) => price(e, slots[i])!));
  return {
    min:
      race + sum3(d, "qual") + cheapest(c, 3) + cheapest(d, 7) + cheapest(d, 9),
    issues,
  };
}
export function score(picks: Picks, entries: Entry[], results: Results) {
  const details = slots.map((s) => {
    const [key, , pts] = s,
      choice = picks[key] || "",
      r = results[key],
      e = byId(entries, choice);
    return {
      key,
      choice,
      result: r?.value ?? null,
      cost: e ? (price(e, s) ?? 0) : 0,
      points: r && !r.void && r.value === choice ? pts : 0,
    };
  });
  return { details, score: details.reduce((a, b) => a + b.points, 0) };
}
export function table(state: State, gp?: GP) {
  const gps = state.gps.filter((g) => g.opened && g.closed && !g.cancelled);
  const season = state.gps.filter((x) => x.opened && !x.cancelled);
  const teams = state.members.filter(
    (m) =>
      m.team &&
      (gp
        ? gp.participants?.includes(m.id)
        : season.length
          ? season.some((x) => x.participants?.includes(m.id))
          : !m.suspended),
  );
  const points = (m: Team, g: GP) =>
    state.tickets.find((t) => t.member === m.id && t.gp === g.id && t.valid)
      ?.score ?? 0;
  const best = gps.map((g) => Math.max(0, ...teams.map((m) => points(m, g))));
  const idx = gp ? gps.findIndex((g) => g.id === gp.id) : gps.length - 1;
  const list = teams
    .map((m) => {
      const values = gps.map((g) => points(m, g));
      const sum = (end: number) =>
        values.slice(0, Math.max(0, end)).reduce((a, b) => a + b, 0);
      return {
        ...m,
        points: gp ? (values[idx] ?? 0) : sum(gps.length),
        prev: gp ? (values[idx - 1] ?? 0) : sum(idx),
        wins: values.filter(
          (v, i) =>
            v > 0 &&
            v === best[i] &&
            slots.every(
              ([k]) => gps[i].results[k]?.value || gps[i].results[k]?.void,
            ),
        ).length,
      };
    })
    .sort((a, b) => b.points - a.points || a.team!.localeCompare(b.team!));
  return list.map((m) => {
    const rank = 1 + list.filter((n) => n.points > m.points).length;
    return {
      ...m,
      rank,
      gap: list[0].points - m.points,
      delta:
        idx > 0 ? 1 + list.filter((n) => n.prev > m.prev).length - rank : 0,
    };
  });
}
export function seed(
  id: string,
  name: string,
  team: string,
  index: number,
  count: number,
  code?: string,
): Entry {
  const band = Math.min(3, Math.floor((index * 4) / Math.max(count, 1)));
  const race = (team ? [17, 13, 9, 6] : [18, 14, 10, 7])[band];
  return {
    id,
    name,
    team,
    code,
    active: true,
    race,
    ...(team
      ? { qual: [11, 8, 6, 4][band], prediction: [7, 5, 4, 3][band] }
      : {}),
  };
}
export function display(g: GP, id?: string | null) {
  return id ? byId(g.entries, id)?.name || g.aliases[id] || id : "—";
}
export const pending = (g: GP) =>
  slots.filter(([k]) => !g.results[k]?.void && !g.results[k]?.value);
export const date = (s?: string | null, full = false) =>
  s
    ? new Date(s).toLocaleString("it-IT", {
        timeZone: "Europe/Rome",
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        ...(full ? { year: "numeric", second: "2-digit" } : {}),
      })
    : "Da definire";
