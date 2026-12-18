import { useState } from "react";
import {
  ArrowUpRight,
  ChevronRight,
  MapPin,
  Trophy,
  Flag,
  Clock3,
} from "lucide-react";
import {
  date,
  display,
  pending,
  slots,
  table,
  type GP,
  type State,
} from "../src/game";
import {
  Badge,
  Countdown,
  Empty,
  LinkRow,
  Schedule,
  SelectGP,
  Status,
  type Context,
} from "./ui";

export function Home({ c }: { c: Context }) {
  const { s, g, mine } = c,
    rank = table(s).find((t) => t.id === s.me.id);
  const last = s.gps.filter((x) => x.opened && x.closed && !x.cancelled).at(-1);
  const lastTicket = s.tickets.find(
    (t) => t.gp === last?.id && t.member === s.me.id && t.valid,
  );
  return (
    <>
      <div className="row intro">
        <h1>Bentornato, {s.me.manager}</h1>
        <div className="team">
          <Badge m={s.me} />
          {s.me.team}
        </div>
      </div>
      {g && !g.closed ? (
        <section className="hero">
          <div className="kicker">
            Prossimo GP &nbsp; / &nbsp; Round {String(g.round).padStart(2, "0")}
          </div>
          <h2>{g.name}</h2>
          <p>
            <MapPin size={16} /> {g.track}
          </p>
          <Schedule g={g} />
          <div className="row start">
            <button className="primary" onClick={() => c.go("Line-up", g.id)}>
              Schiera la scuderia <ArrowUpRight size={18} />
            </button>
            <Status g={g} t={mine} />
          </div>
          <div className="deadline">
            <div>
              <small>Chiusura line-up</small>
              <b>{date(g.deadline)}</b>
            </div>
            <Countdown g={g} offset={c.offset} />
          </div>
        </section>
      ) : (
        <div className="hero">
          <div className="kicker">Stagione {s.year}</div>
          <h2>Nessun GP in arrivo</h2>
          <p>
            {s.me.admin
              ? "Sincronizza il calendario o inserisci un Gran Premio."
              : "Il calendario è in aggiornamento."}
          </p>
          {s.me.admin && (
            <button className="primary" onClick={() => c.go("Admin")}>
              Gestisci lega <ChevronRight size={17} />
            </button>
          )}
        </div>
      )}
      {g?.notice && (
        <p className="notice">
          {g.notice}{" "}
          {mine?.issued && !mine.valid
            ? "Correggi e riconferma la line-up."
            : ""}
        </p>
      )}
      <div className="stats">
        <button className="card" onClick={() => c.go("Classifica")}>
          <Trophy />
          <small>Posizione in lega</small>
          <strong>
            {rank?.rank || "–"}° <small>su {table(s).length} scuderie</small>
          </strong>
        </button>
        <button className="card" onClick={() => c.go("Classifica")}>
          <Flag />
          <small>Punti stagione</small>
          <strong>
            {rank?.points || 0} <small>pt</small>
          </strong>
        </button>
        <button
          className="card"
          onClick={() => c.go(last ? "Risultati" : "Calendario", last?.id)}
        >
          <Clock3 />
          <small>Ultimo risultato</small>
          <strong>
            {last ? lastTicket?.score || 0 : "–"}{" "}
            <small>{last?.name || "In attesa"}</small>
          </strong>
        </button>
      </div>
      <div className="two">
        <section className="card">
          <div className="row">
            <h3>Classifica</h3>
            <button className="text" onClick={() => c.go("Classifica")}>
              Tutte <ChevronRight size={15} />
            </button>
          </div>
          {table(s)
            .slice(0, 5)
            .map((t) => (
              <div key={t.id} className="leader">
                <b>{t.rank}</b>
                <Badge m={t} />
                <span>{t.team}</span>
                <b>{t.points} pt</b>
              </div>
            ))}
        </section>
        <section className="card">
          <h3>Prossimi appuntamenti</h3>
          {s.gps
            .filter((x) => !x.closed)
            .slice(0, 4)
            .map((x) => (
              <LinkRow
                key={x.id}
                title={x.name}
                text={date(x.race) + " · " + x.track}
                onClick={() => c.go("Line-up", x.id)}
              />
            ))}
          {!s.gps.some((x) => !x.closed) && <p>Nessuna data disponibile.</p>}
        </section>
      </div>
    </>
  );
}
export function Calendar({ c }: { c: Context }) {
  return (
    <>
      <h1>Calendario</h1>
      {!c.s.gps.length && <Empty>Nessun GP disponibile.</Empty>}
      <div className="two">
        {c.s.gps.map((g) => {
          const t = c.s.tickets.find(
            (t) => t.gp === g.id && t.member === c.s.me.id,
          );
          return (
            <section className="card" key={g.id}>
              <div className="row">
                <div className="kicker">
                  Round {String(g.round).padStart(2, "0")}
                </div>
                <Status g={g} t={t} />
              </div>
              <h3>{g.name}</h3>
              <small>{g.track}</small>
              <Schedule g={g} />
              {g.notice && <p className="notice">{g.notice}</p>}
              <div className="row">
                <small>
                  {g.closed
                    ? g.opened && pending(g).length
                      ? "Risultati provvisori"
                      : ""
                    : "Chiusura · " + date(g.deadline)}
                </small>
                {!g.cancelled && (
                  <button
                    onClick={() =>
                      c.go(g.closed ? "Risultati" : "Line-up", g.id)
                    }
                  >
                    {g.closed ? "Risultati" : "Line-up"}
                    <ChevronRight size={16} />
                  </button>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
function Board({ s, g }: { s: State; g?: GP }) {
  return (
    <div className="card board">
      <div className="rank labels">
        <span>Pos</span>
        <span>Scuderia</span>
        <span>±</span>
        <span>Vitt.</span>
        <span>Gap</span>
        <span>Pt</span>
      </div>
      {table(s, g).map((t) => (
        <div className={"rank " + (s.me.id === t.id ? "self" : "")} key={t.id}>
          <b>{t.rank}</b>
          <div className="team">
            <Badge m={t} />
            <span>
              {t.team}
              <small>{t.manager}</small>
            </span>
          </div>
          <span
            className={t.delta > 0 ? "success" : t.delta < 0 ? "error" : ""}
          >
            {t.delta > 0 ? "+" : ""}
            {t.delta || "–"}
          </span>
          <span>{t.wins}</span>
          <span>{t.gap ? "−" + t.gap : "–"}</span>
          <b>{t.points}</b>
        </div>
      ))}
    </div>
  );
}
export function Ranking({ c }: { c: Context }) {
  const gps = c.s.gps
    .filter((g) => g.opened && g.closed && !g.cancelled)
    .reverse();
  return (
    <>
      <h1>Classifica {c.s.year}</h1>
      <Board s={c.s} />
      <p className="hint">
        ± indica la variazione di posizione dopo l’ultimo GP. Le vittorie
        includono i primi posti a pari merito nei GP conclusi con punti.
      </p>
      <h2>Storico GP</h2>
      <section className="card">
        {!gps.length && <p>Ancora nessun GP disputato nella lega.</p>}
        {gps.map((g) => (
          <LinkRow
            key={g.id}
            title={g.name}
            text={
              date(g.race) +
              " · " +
              (c.s.tickets.find(
                (t) => t.gp === g.id && t.member === c.s.me.id && t.valid,
              )?.score || 0) +
              " pt" +
              (pending(g).length ? " · Provvisorio" : "")
            }
            onClick={() => c.go("Risultati", g.id)}
          />
        ))}
      </section>
    </>
  );
}
export function Results({ c }: { c: Context }) {
  const { s, g } = c,
    [first, set] = useState(s.me.id),
    [other, compare] = useState("");
  if (!g) return <Empty>Nessun risultato.</Empty>;
  const members = s.members.filter(
    (m) => m.team && (m.id === s.me.id || g.participants?.includes(m.id)),
  );
  const ticket = (id: string) =>
    s.tickets.find((t) => t.member === id && g.id === t.gp && t.valid);
  const pick = (id: string, fn: (v: string) => void, second = false) => (
    <select
      aria-label={second ? "Seconda scuderia" : "Prima scuderia"}
      value={id}
      onChange={(e) => fn(e.target.value)}
    >
      {second && <option value="">Confronta con…</option>}
      {members
        .filter((m) => !second || m.id !== first)
        .map((m) => (
          <option key={m.id} value={m.id}>
            {m.team}
          </option>
        ))}
    </select>
  );
  return (
    <>
      <div className="row title">
        <h1>Risultati</h1>
        <SelectGP c={c} page="Risultati" />
      </div>
      {!g.closed || g.cancelled ? (
        <Empty>
          {g.cancelled
            ? "GP annullato."
            : "Confronto disponibile dopo il blocco."}
        </Empty>
      ) : (
        <>
          <div className="row">
            <h2>{g.name}</h2>
            <span className="status">
              {pending(g).length ? "Provvisorio" : "Completo"}
            </span>
          </div>
          <p className="hint">
            Jolpica · F1DB · Controllo{" "}
            {g.checked ? date(g.checked, true) : "in attesa"}
          </p>
          <section className="card">
            <div className="two mb-4">
              {pick(first, (v) => {
                set(v);
                compare("");
              })}
              {pick(other, compare, true)}
            </div>
            {!ticket(first) && <p>Nessuna consegna valida. Punteggio zero.</p>}
            <div className={"compare " + (other ? "double" : "")}>
              <div className="labels">
                <b>{first === s.me.id ? "La tua scelta" : "Scelta"}</b>
                {other && <b>Confronto</b>}
                <b>Risultato</b>
                <b>Punti</b>
              </div>
              {slots.map(([k, label]) => {
                const r = g.results[k];
                const pts = (id: string) =>
                  ticket(id)?.details?.find((d) => d.key === k)?.points || 0;
                return (
                  <section key={k}>
                    <small>
                      {label} · {r?.source || "In attesa"} {r?.at && date(r.at)}
                    </small>
                    <div>
                      <span>{display(g, ticket(first)?.choices?.[k])}</span>
                      {other && (
                        <span>{display(g, ticket(other)?.choices?.[k])}</span>
                      )}
                      <strong>
                        {r?.void
                          ? "Annullato"
                          : r?.value
                            ? display(g, r.value)
                            : "In attesa"}
                      </strong>
                      <b className={pts(first) ? "success" : ""}>
                        {pts(first)}
                        {other && " / " + pts(other)}
                      </b>
                    </div>
                  </section>
                );
              })}
            </div>
            <div className="row mt-4">
              <h3>Totale</h3>
              <h3>
                {ticket(first)?.score || 0}
                {other && " / " + (ticket(other)?.score || 0)} pt
              </h3>
            </div>
          </section>
          {g.opened && (
            <>
              <h2>Classifica GP</h2>
              <Board s={s} g={g} />
            </>
          )}
        </>
      )}
    </>
  );
}
export function Rules() {
  return (
    <div className="narrow">
      <h1>Regolamento</h1>
      <section className="card rules">
        <h3>10 scelte · 56 punti</h3>
        {slots.map(([k, l, p]) => (
          <div className="row detail" key={k}>
            <span>{l}</span>
            <b>{p} pt</b>
          </div>
        ))}
        <h3>Gara · 45 punti</h3>
        <p>
          Conta l’ordine ufficiale dopo penalità e squalifiche. Ogni posizione
          vale solo se esatta. Puoi scegliere un costruttore diverso da quello
          del tuo vincitore. Il costruttore vincente è quello del primo
          classificato. Indovinarli entrambi vale 30 punti.
        </p>
        <h3>Qualifica · 6 punti</h3>
        <p>
          Vale la qualifica principale prima delle penalità sulla griglia.
          Sprint e Qualifica Sprint sono escluse. Scegli tre piloti diversi per
          il podio e tre diversi in qualifica. L’ultimo non può essere sul podio
          di gara. Tutte le altre ripetizioni sono ammesse.
        </p>
        <h3>Prediction · 5 punti</h3>
        <p>
          Vale il miglior giro valido in gara anche senza punti reali. L’ultimo
          è l’ultimo ufficialmente classificato, inclusi i ritirati classificati
          ed esclusi non partiti, squalificati e non classificati. Il Pilota del
          giorno è il vincitore del premio ufficiale Driver of the Day.
        </p>
        <h3>Crediti e consegna</h3>
        <p>
          Il budget del GP è uguale per tutti, si rinnova senza accumulo e copre
          le tre sezioni. Ogni scelta costa i crediti indicati, anche se ripeti
          un pilota. Cambiarla sostituisce il costo. I crediti sono virtuali,
          senza valore economico, non acquistabili e non trasferibili.
        </p>
        <p>
          Conferma prima dell’inizio della qualifica principale o della scadenza
          anticipata indicata. Vale l’ultima conferma valida. Una bozza resta
          privata e non la sostituisce. Se il listino cambia, controlla il
          totale e riconferma le formazioni non valide. Senza conferma valida
          ottieni zero.
        </p>
        <h3>Classifiche</h3>
        <p>
          Sommiamo i punti dei GP della stagione. A pari punti vale la stessa
          posizione. I risultati in attesa sono provvisori. Le voci annullate
          valgono zero. Nessun bonus o penalità.
        </p>
        <p>
          Dati sportivi rielaborati da{" "}
          <a href="https://github.com/jolpica/jolpica-f1">Jolpica F1</a> (
          <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/">
            CC BY-NC-SA 4.0
          </a>
          ) e <a href="https://github.com/f1db/f1db">F1DB</a> (
          <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>).
          Gioco indipendente senza affiliazione con gli organizzatori.
        </p>
      </section>
    </div>
  );
}
