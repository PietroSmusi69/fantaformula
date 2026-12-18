import { useState } from "react";
import { DateTime } from "luxon";
import { Plus, RefreshCw, Search, Download } from "lucide-react";
import { api, Badge, Empty, SelectGP, Upload, type Context } from "./ui";
import {
  byId,
  date,
  display,
  minimum,
  pending,
  seed,
  slots,
  table,
  type GP,
  type Entry,
  type Key,
  type Prices,
  type State,
} from "../src/game";

const reason = () =>
  prompt("Motivo della modifica (almeno 2 caratteri)")?.trim();
function csv(s: State) {
  const rows = [
    [
      "Anno",
      "GP",
      "Posizione",
      "Scuderia",
      "Manager",
      "Punti",
      "Distacco",
      "Variazione",
      "Vittorie",
      "Stato",
    ],
  ];
  for (const g of [
    undefined,
    ...s.gps.filter((x) => x.opened && x.closed && !x.cancelled),
  ]) {
    for (const t of table(s, g))
      rows.push([
        String(s.year),
        g?.name || "Stagione",
        String(t.rank),
        t.team!,
        t.manager,
        String(t.points),
        String(t.gap),
        String(t.delta),
        String(t.wins),
        g && pending(g).length ? "Provvisorio" : "",
      ]);
  }
  const body = rows
    .map((r) =>
      r
        .map(
          (v) =>
            '"' +
            (/^[\s]*[=@+\-]/.test(v) ? "'" : "") +
            v.replaceAll('"', '""') +
            '"',
        )
        .join(";"),
    )
    .join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(["\ufeff" + body], { type: "text/csv;charset=utf-8" }),
  );
  a.download = "Classifica-" + s.year + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function Settings({ c }: { c: Context }) {
  const { league: l } = c.s,
    [file, setFile] = useState<File>();
  return (
    <div className="two">
      <form
        className="card stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const p = Object.fromEntries(new FormData(e.currentTarget));
          if (
            (await c.save("settings", {
              ...p,
              year: +p.year,
              budget: +p.budget,
              remove: !!p.remove,
            })) &&
            file
          )
            await c.save("upload", { league: true }, "Logo lega salvato", file);
        }}
      >
        <h3>Impostazioni lega</h3>
        <label>
          Nome della lega
          <input
            name="name"
            defaultValue={l.name}
            minLength={2}
            maxLength={50}
            required
          />
        </label>
        <div className="two">
          <label>
            Stagione attiva
            <input
              name="year"
              type="number"
              defaultValue={l.year}
              min="1950"
              max="2200"
              required
            />
          </label>
          <label>
            Budget standard
            <input
              name="budget"
              type="number"
              min="1"
              defaultValue={l.budget}
              required
            />
          </label>
        </div>
        <small>
          Il nuovo budget si applica ai GP futuri non aperti della stagione
          attiva. Cambiare anno mantiene lo storico.
        </small>
        <Upload onFile={setFile} />
        {l.logo && !file && (
          <label>
            <input type="checkbox" name="remove" /> Rimuovi logo lega
          </label>
        )}
        <label>
          Motivo
          <input
            name="reason"
            required
            minLength={2}
            defaultValue="Configurazione della lega"
          />
        </label>
        <button className="primary">Salva impostazioni</button>
      </form>
      <div className="card stack">
        <h3>Sincronizzazione</h3>
        <span>
          Automatica · {l.scheduled ? "Attivata ogni 30 minuti" : "Da attivare"}
        </span>
        <p>{l.status}</p>
        <small>
          Ultimo controllo · {l.synced ? date(l.synced, true) : "mai"}
        </small>
        <button
          onClick={() => c.save("schedule", {}, "Programmazione attivata")}
        >
          {l.scheduled ? "Riconfigura" : "Attiva"} sincronizzazione
        </button>
        <small>
          Jolpica fornisce calendario e risultati. F1DB fornisce il Pilota del
          giorno. I nuovi GP richiedono l’apertura dal listino.
        </small>
      </div>
    </div>
  );
}
function Members({ c }: { c: Context }) {
  const [code, set] = useState(""),
    [busy, wait] = useState(false);
  const link = code ? location.origin + "/#invito=" + code : "";
  return (
    <div className="two">
      <section className="card">
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            const p = Object.fromEntries(new FormData(e.currentTarget));
            wait(true);
            try {
              const r = await api<{ code: string }>("invite", {
                hours: +p.hours,
                cap: +p.cap,
              });
              set(r.code);
              await c.refresh(c.s.year);
            } catch (e) {
              c.toast((e as Error).message);
            } finally {
              wait(false);
            }
          }}
        >
          <h3>Inviti</h3>
          <div className="two">
            <label>
              Utilizzi massimi
              <input
                name="cap"
                min="1"
                max="500"
                type="number"
                required
                defaultValue="1"
              />
            </label>
            <label>
              Durata in ore
              <input
                name="hours"
                min="1"
                max="8760"
                type="number"
                required
                defaultValue="48"
              />
            </label>
          </div>
          <button className="primary" disabled={busy}>
            Crea invito
          </button>
        </form>
        {code && (
          <div className="notice stack">
            <small>
              Copia ora il codice o il link. Non sarà mostrato di nuovo.
            </small>
            <code>{code}</code>
            <input
              aria-label="Link invito"
              readOnly
              value={link}
              onFocus={(e) => e.target.select()}
            />
            <button
              onClick={() =>
                navigator.clipboard.writeText(link).then(
                  () => c.toast("Link copiato"),
                  () => c.toast("Seleziona e copia il link."),
                )
              }
            >
              Copia link
            </button>
          </div>
        )}
        {c.s.invites.map((i) => (
          <div className="row detail" key={i.id}>
            <span>
              {i.uses} / {i.cap} utilizzi
              <small>
                {date(i.expires, true)} · {i.id.slice(0, 6)}
              </small>
            </span>
            {i.revoked ? (
              "Revocato"
            ) : Date.parse(i.expires) < Date.now() ? (
              "Scaduto"
            ) : i.uses >= i.cap ? (
              "Esaurito"
            ) : (
              <button
                onClick={async () => {
                  if (
                    confirm("Revocare l’invito?") &&
                    (await c.save("revoke", { id: i.id }))
                  )
                    set("");
                }}
              >
                Revoca
              </button>
            )}
          </div>
        ))}
      </section>
      <section className="card">
        <h3>Membri</h3>
        {c.s.members.map((m) => (
          <div className="row detail" key={m.id}>
            <div className="team">
              <Badge m={m} />
              <span>
                {m.team || "In registrazione"}
                <small>{m.manager}</small>
              </span>
            </div>
            {m.admin ? (
              "Admin"
            ) : (
              <button
                onClick={() => {
                  const r = reason();
                  if (r) c.save("suspend", { id: m.id, reason: r });
                }}
              >
                {m.suspended ? "Riattiva" : "Sospendi"}
              </button>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}
const zone = "Europe/Rome";
function local(s?: string | null) {
  return s ? DateTime.fromISO(s, { zone }).toFormat("yyyy-MM-dd'T'HH:mm") : "";
}
function EventForm({ c, g, done }: { c: Context; g?: GP; done: () => void }) {
  return (
    <form
      className="card stack"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.currentTarget));
        function utc(k: string) {
          return f[k]
            ? DateTime.fromISO(String(f[k]), { zone }).toUTC().toISO()
            : null;
        }
        if (
          await c.save(
            "event",
            {
              ...f,
              gp: g?.id,
              version: g?.version,
              year: g?.year || c.s.league.year,
              round: +f.round,
              race: utc("race"),
              qual: utc("qual"),
              deadline: utc("deadline"),
            },
            "Calendario aggiornato",
          )
        )
          done();
      }}
    >
      <h3>{g ? "Modifica GP" : "Nuovo GP · " + c.s.league.year}</h3>
      <div className="two">
        <label>
          Gran Premio
          <input required name="name" defaultValue={g?.name} />
        </label>
        <label>
          Round
          <input
            required
            type="number"
            min="1"
            name="round"
            defaultValue={
              g?.round || Math.max(0, ...c.s.gps.map((x) => x.round)) + 1
            }
          />
        </label>
        <label>
          Circuito
          <input name="track" required defaultValue={g?.track} />
        </label>
        <label>
          ID circuito Jolpica
          <input
            name="circuit"
            readOnly={g?.opened}
            required
            pattern="[a-zA-Z0-9_\-]+"
            defaultValue={g?.circuit}
          />
        </label>
        <label>
          Qualifica principale
          <input
            type="datetime-local"
            name="qual"
            defaultValue={local(g?.qual)}
          />
        </label>
        <label>
          Gara
          <input
            type="datetime-local"
            name="race"
            defaultValue={local(g?.race)}
          />
        </label>
        <label>
          Chiusura anticipata (facoltativa)
          <input
            type="datetime-local"
            name="deadline"
            defaultValue={g?.deadline !== g?.qual ? local(g?.deadline) : ""}
          />
        </label>
        <label>
          Motivo
          <input
            required
            minLength={2}
            name="reason"
            defaultValue={g ? "Riprogrammazione" : "Inserimento manuale"}
          />
        </label>
      </div>
      <small>
        Orari italiani. Lascia vuota la chiusura per usare l’orario di
        qualifica. Gli orari salvati a mano hanno precedenza sul calendario
        automatico. Per importare risultati servono ID circuito e round
        corrispondenti a Jolpica.
      </small>
      <button className="primary" disabled={g?.closed}>
        Salva GP
      </button>
    </form>
  );
}
const cols: [Prices, string][] = [
  ["race", "Gara"],
  ["qual", "Qual."],
  ["prediction", "Pred."],
  ["fast", "Giro"],
  ["last", "Ultimo"],
  ["day", "Giorno"],
];
function List({ c, g }: { c: Context; g: GP }) {
  const [entries, setEntries] = useState(g.entries),
    [limit, budget] = useState(g.budget),
    [q, search] = useState(""),
    [preview, set] = useState<{
      min: number;
      invalid: number;
      count: number;
      proof: string;
    }>(),
    [why, explain] = useState(g.opened ? "" : "Listino iniziale");
  const [loading, wait] = useState(false);
  const teams = entries.filter((e) => !e.team),
    prev = c.s.gps[c.s.gps.findIndex((x) => x.id === g.id) - 1];
  const { min, issues } = minimum(entries),
    data = { entries, gp: g.id, version: g.version, budget: limit };
  function alter(e: Entry, patch: Partial<Entry>) {
    set(undefined);
    setEntries(entries.map((x) => (x === e ? { ...e, ...patch } : x)));
  }
  function add(driver: boolean) {
    const id = prompt(
      "ID univoco Jolpica · lettere, cifre, trattino o _",
    )?.trim();
    if (!id) return;
    if (entries.some((e) => e.id === id) || !/^[a-zA-Z0-9_-]+$/.test(id))
      return c.toast("ID già usato o non valido.");
    const name = prompt(
      driver ? "Nome e cognome del pilota" : "Nome del costruttore",
    )?.trim();
    if (!name) return;
    set(undefined);
    setEntries([
      ...entries,
      seed(
        id,
        name,
        driver ? teams[0]?.id || "da_assegnare" : "",
        entries.length,
        entries.length + 1,
      ),
    ]);
    search("");
  }
  if (g.closed)
    return <Empty>Listino bloccato alla scadenza. Budget {g.budget} cr.</Empty>;
  const good = min != null && min <= limit;
  return (
    <section className="card stack">
      <div className="row">
        <h3>{g.opened ? "Listino aperto" : "Anteprima listino"}</h3>
        <button
          disabled={!prev || !prev.entries.length}
          onClick={() => {
            if (prev) {
              setEntries(prev.entries);
              budget(prev.budget);
              set(undefined);
            }
          }}
        >
          Copia dal GP precedente
        </button>
      </div>
      {!g.opened && (
        <div>
          <button
            disabled={loading}
            onClick={async () => {
              const y = prompt(
                "Anno della griglia di riferimento. Useremo l’ultima gara disputata in quell’anno. Controlla piloti e costruttori prima di pubblicare.",
                String(Math.min(g.year - 1, new Date().getFullYear())),
              );
              if (!y) return;
              wait(true);
              try {
                const r = await api<{ entries: Entry[] }>("reference", {
                  year: +y,
                });
                setEntries(r.entries);
                set(undefined);
                search("");
                explain(
                  "Base Jolpica " + y + " rivista per la stagione " + g.year,
                );
                c.toast(
                  "Griglia di riferimento caricata. Verifica sostituzioni e squadre.",
                );
              } catch (e) {
                c.toast((e as Error).message);
              } finally {
                wait(false);
              }
            }}
          >
            {loading ? "Caricamento…" : "Carica griglia di riferimento"}
          </button>
        </div>
      )}
      <div className="two">
        <label>
          Budget GP
          <input
            type="number"
            min="1"
            value={limit || ""}
            onChange={(e) => {
              budget(+e.target.value);
              set(undefined);
            }}
          />
        </label>
        <label>
          Costo minimo
          <strong className={good ? "success" : "error"}>
            {min ?? "–"} cr{" "}
            {!good && min !== null ? "· Budget insufficiente" : ""}
          </strong>
        </label>
      </div>
      {!!issues.length && <p className="error">{issues.join(" · ")}</p>}
      <small>
        Per ogni pilota indica Gara, Qualifica e Prediction. Lascia vuote le tre
        colonne finali per usare il costo Prediction. Disattiva gli assenti.
        Verifica gli abbinamenti della griglia prima di aprire il GP.
      </small>
      <div className="row">
        <label className="search">
          <Search size={16} />
          <input
            aria-label="Cerca nel listino"
            placeholder="Cerca nel listino"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => add(false)}>
            <Plus size={16} />
            Costruttore
          </button>
          <button onClick={() => add(true)}>
            <Plus size={16} />
            Pilota
          </button>
        </div>
      </div>
      <div className="prices">
        <div className="priceRow labels">
          <span>Attivo · Nome</span>
          <span>Costruttore</span>
          {cols.map(([k, l]) => (
            <span key={k}>{l}</span>
          ))}
        </div>
        {entries
          .filter((e) =>
            (e.name + " " + e.id + " " + (byId(entries, e.team)?.name || ""))
              .toLowerCase()
              .includes(q.toLowerCase()),
          )
          .map((e) => (
            <div className="priceRow" key={e.id}>
              <label className="entry">
                <input
                  type="checkbox"
                  checked={e.active}
                  onChange={() => alter(e, { active: !e.active })}
                />
                <span>
                  {e.name}
                  <small>{e.id}</small>
                </span>
              </label>
              {e.team ? (
                <select
                  aria-label={"Squadra " + e.name}
                  value={e.team}
                  onChange={(x) => alter(e, { team: x.target.value })}
                >
                  <option value="da_assegnare">Assegna…</option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              ) : (
                <small>Costruttore</small>
              )}
              {cols.slice(0, e.team ? 6 : 1).map(([k, l]) => (
                <label key={k}>
                  <span>{l}</span>
                  <input
                    aria-label={e.name + " " + l}
                    type="number"
                    min="0"
                    max="99999"
                    placeholder="–"
                    value={e[k] ?? ""}
                    onChange={(x) =>
                      alter(e, {
                        [k]: x.target.value === "" ? null : +x.target.value,
                      })
                    }
                  />
                </label>
              ))}
            </div>
          ))}
      </div>
      <label>
        Motivo
        <input
          value={why}
          onChange={(e) => explain(e.target.value)}
          placeholder="Es. Sostituzione di un pilota"
        />
      </label>
      <button
        disabled={!good}
        onClick={async () => {
          try {
            set(await api("preview", data));
          } catch (e) {
            c.toast((e as Error).message);
          }
        }}
      >
        Anteprima impatto
      </button>
      {preview && (
        <div className="notice stack">
          <b>
            Minimo {preview.min} cr · Budget {limit} cr
          </b>
          <span>
            {preview.count} conferme attuali · {preview.invalid} da
            riconfermare. {g.opened && "Tutti vedranno un avviso."}
          </span>
          <div className="row">
            {[false, true]
              .filter((open) => !g.opened || !open)
              .map((open) => (
                <button
                  key={String(open)}
                  className={open || g.opened ? "primary" : ""}
                  disabled={why.trim().length < 2}
                  onClick={() => {
                    if (
                      confirm(
                        open
                          ? "Aprire il GP alle consegne?"
                          : "Confermare le modifiche a tutto il listino?",
                      )
                    )
                      c.save(
                        "prices",
                        { ...data, proof: preview.proof, reason: why, open },
                        "Listino aggiornato",
                      );
                  }}
                >
                  {open
                    ? "Salva e apri GP"
                    : g.opened
                      ? "Conferma e salva in blocco"
                      : "Salva senza aprire"}
                </button>
              ))}
          </div>
        </div>
      )}
    </section>
  );
}
function Corrections({ c, g }: { c: Context; g: GP }) {
  const [k, choose] = useState<Key>("p1"),
    [mode, set] = useState("manual");
  return (
    <section className="card stack">
      <div className="row">
        <h3>Risultati · {g.name}</h3>
        <a
          target="_blank"
          rel="noreferrer"
          href={
            "https://www.formula1.com/en/results/" +
            g.year +
            "/awards/driver-of-the-day"
          }
        >
          Premio ufficiale ↗
        </a>
      </div>
      <small>
        Controllo GP · {g.checked ? date(g.checked, true) : "da effettuare"}
      </small>
      {g.warning && <p className="notice">{g.warning}</p>}
      {slots.map(([key, l]) => {
        const r = g.results[key];
        return (
          <button
            key={key}
            className={"linkrow " + (k === key ? "active" : "")}
            onClick={() => choose(key)}
          >
            <span>
              {l}
              <small>{r?.manual ? "Protetto · Admin" : r?.source}</small>
            </span>
            <b>
              {r?.void
                ? "Annullato"
                : r?.value
                  ? display(g, r.value)
                  : "In attesa"}
            </b>
          </button>
        );
      })}
      {g.closed && !g.cancelled ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const p = Object.fromEntries(new FormData(e.currentTarget));
            if (confirm("Applicare la correzione e ricalcolare i punti?"))
              c.save(
                "correct",
                { ...p, gp: g.id, version: g.version, key: k, mode },
                "Risultato aggiornato",
              );
          }}
        >
          <h3>{slots.find((x) => x[0] === k)?.[1]}</h3>
          <select
            aria-label="Tipo correzione"
            value={mode}
            onChange={(e) => set(e.target.value)}
          >
            <option value="manual">Correzione manuale protetta</option>
            <option value="void">Voce annullata · 0 punti</option>
            <option value="auto">Ripristina sincronizzazione</option>
          </select>
          {mode === "manual" && (
            <>
              <label>
                Risultato
                <select name="value" required key={k}>
                  <option value="">Scegli…</option>
                  {g.entries
                    .filter((e) => !!e.team !== (k === "team"))
                    .map((e) => (
                      <option value={e.id} key={e.id}>
                        {e.name}
                      </option>
                    ))}
                  {Object.keys(g.aliases)
                    .filter((id) => !byId(g.entries, id))
                    .map((id) => (
                      <option key={id} value={id}>
                        {g.aliases[id]} · fonte
                      </option>
                    ))}
                </select>
              </label>
              {k === "p1" && (
                <label>
                  Costruttore per sostituto fuori listino
                  <select name="constructorId">
                    <option value="">Usa abbinamento del listino</option>
                    {g.entries
                      .filter((e) => !e.team)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
            </>
          )}
          {k === "p1" && (
            <small>
              La modifica del vincitore aggiorna anche il costruttore. Controlla
              il resto del podio.
            </small>
          )}
          <label>
            Motivo
            <input name="reason" required minLength={2} />
          </label>
          <button className="primary">Correggi risultato</button>
          <div className="row">
            {(["qual", "race"] as const).map((x) => (
              <button
                type="button"
                className="error"
                key={x}
                onClick={() => {
                  const r = reason();
                  if (
                    r &&
                    confirm(
                      x === "qual"
                        ? "Azzerare solo le 3 voci di qualifica?"
                        : "Azzerare le 4 voci di gara e le 3 Prediction?",
                    )
                  )
                    c.save(
                      "session",
                      { gp: g.id, version: g.version, scope: x, reason: r },
                      "Sessione annullata",
                    );
                }}
              >
                Annulla {x === "qual" ? "qualifica" : "gara e Prediction"}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() =>
              c.save(
                "recalc",
                { gp: g.id, version: g.version },
                "Punti ricalcolati",
              )
            }
          >
            Ricalcola classifica
          </button>
        </form>
      ) : (
        <small>
          Correzioni disponibili solo dopo la chiusura di un GP non annullato.
        </small>
      )}
    </section>
  );
}
export default function Admin({ c }: { c: Context }) {
  const [tab, set] = useState("Lega"),
    [adding, add] = useState(false);
  const g = c.g;
  return (
    <>
      <div className="row title">
        <h1>Amministrazione</h1>
        <div className="flex gap-2 flex-wrap">
          <button onClick={() => csv(c.s)}>
            <Download size={15} /> Esporta CSV
          </button>
          <button
            className="primary"
            onClick={() =>
              c.save(
                "sync",
                { gp: g?.id },
                "Controllo terminato. Verifica lo stato.",
              )
            }
          >
            <RefreshCw size={15} /> Sincronizza ora
          </button>
        </div>
      </div>
      <p className="hint">
        {c.s.league.status} · Stagione attiva {c.s.league.year}
      </p>
      <div className="tabs">
        {[
          "Lega",
          "Inviti e membri",
          "Calendario",
          "Listino",
          "Risultati",
          "Registro",
        ].map((t) => (
          <button
            key={t}
            className={t === tab ? "active" : ""}
            onClick={() => {
              set(t);
              add(false);
            }}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "Lega" ? (
        <Settings c={c} />
      ) : tab === "Inviti e membri" ? (
        <Members c={c} />
      ) : tab === "Registro" ? (
        <section className="card">
          <h3>Registro · ultime 80 modifiche</h3>
          {c.s.logs.map((l, i) => (
            <details key={i}>
              <summary>
                {date(l.at, true)} · {l.action} · {l.actor}
              </summary>
              <p>{l.reason}</p>
              <pre>
                {JSON.stringify({ prima: l.before, dopo: l.after }, null, 2)}
              </pre>
            </details>
          ))}
        </section>
      ) : (
        <>
          <div className="row my-4">
            {g && <SelectGP c={c} page="Admin" />}
            {tab === "Calendario" && (
              <button onClick={() => add(!adding)}>
                {adding ? "Torna al GP" : "Aggiungi GP"}
              </button>
            )}
          </div>
          {tab === "Calendario" ? (
            <>
              {(!g || adding || !g.closed) && (
                <EventForm
                  key={(adding ? "new" : g?.id) + String(g?.version)}
                  c={c}
                  g={adding ? undefined : g}
                  done={() => add(false)}
                />
              )}
              {g && !g.cancelled && !adding && (
                <button
                  className="mt-4 error"
                  onClick={() => {
                    const r = reason();
                    if (
                      r &&
                      confirm("Annullare definitivamente questo GP per tutti?")
                    )
                      c.save("cancel", {
                        gp: g.id,
                        version: g.version,
                        reason: r,
                      });
                  }}
                >
                  Annulla GP
                </button>
              )}
            </>
          ) : !g ? (
            <Empty>Sincronizza o aggiungi prima un GP.</Empty>
          ) : tab === "Listino" ? (
            <List key={g.id + g.version} c={c} g={g} />
          ) : (
            <Corrections key={g.id + g.version} c={c} g={g} />
          )}
        </>
      )}
    </>
  );
}
