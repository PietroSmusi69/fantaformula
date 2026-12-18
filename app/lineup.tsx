import { useEffect, useRef, useState } from "react";
import {
  Copy,
  ChevronDown,
  Search,
  Check,
  X,
  ReceiptText,
  Save,
} from "lucide-react";
import {
  slots,
  sections,
  check,
  display,
  byId,
  price,
  date,
  type Picks,
  type Key,
  type Ticket,
} from "../src/game";
import {
  api,
  Countdown,
  Empty,
  HttpError,
  SelectGP,
  Status,
  type Context,
} from "./ui";

export default function Lineup({ c }: { c: Context }) {
  const { g, mine, s } = c;
  const [p, set] = useState<Picks>(mine?.draft || mine?.choices || {}),
    [active, pick] = useState<Key>(),
    [text, search] = useState(""),
    [status, write] = useState(""),
    [busy, wait] = useState(false),
    [receipt, show] = useState(false),
    [warning, warn] = useState("");
  const queue = useRef(Promise.resolve()),
    seq = useRef(0),
    dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (active || receipt) dialog.current?.showModal();
    else dialog.current?.close();
  }, [active, receipt]);
  if (!g) return <Empty>Nessun GP in calendario.</Empty>;
  const round = g;
  const previous = s.gps
    .slice(
      0,
      s.gps.findIndex((x) => x.id === g.id),
    )
    .reverse()
    .map((x) =>
      s.tickets.find((t) => t.gp === x.id && t.member === s.me.id && t.valid),
    )
    .find(Boolean);
  const { costs, total, errors, valid } = check(g.entries, g.budget, p);
  const filled = Object.keys(p).length;
  const current = slots.find(([k]) => k === active);
  function draft(next: Picks) {
    set(next);
    c.draft(round.id, next);
    write("Salvataggio…");
    const n = ++seq.current;
    queue.current = queue.current.then(async () => {
      try {
        await api("draft", { gp: round.id, picks: next });
        if (seq.current === n) write("Bozza salvata");
      } catch (e) {
        if (seq.current === n) write("Errore · " + (e as Error).message);
      }
    });
    pick(undefined);
  }
  async function confirm() {
    wait(true);
    warn("");
    try {
      await queue.current;
      await api<Ticket>("confirm", {
        gp: round.id,
        picks: p,
        version: round.version,
        total,
      });
      await c.refresh(s.year);
      show(true);
      write("Consegna registrata");
    } catch (e) {
      warn((e as Error).message);
      if (e instanceof HttpError && [401, 409].includes(e.status))
        await c.refresh(s.year);
    } finally {
      wait(false);
    }
  }
  const matches = g.entries.filter(
    (e) =>
      e.active &&
      !!e.team !== (active === "team") &&
      [e.name, e.code, byId(g.entries, e.team)?.name]
        .join(" ")
        .toLowerCase()
        .includes(text.toLowerCase()),
  );
  const ready = g.opened && !g.closed;
  return (
    <>
      <div className="row title">
        <h1>La mia line-up</h1>
        <SelectGP c={c} page="Line-up" />
      </div>
      <div className="card row">
        <div>
          <Status g={g} t={mine} />
          <h3>{g.name}</h3>
          <small>Chiusura · {date(g.deadline)}</small>
        </div>
        <Countdown g={g} offset={c.offset} />
      </div>
      {g.notice && (
        <p className="notice">
          {g.notice}{" "}
          {mine?.issued && !mine.valid ? "Riconferma la line-up." : ""}
        </p>
      )}
      {!ready ? (
        <Empty>
          {g.cancelled
            ? "GP annullato"
            : g.closed
              ? "Consegne chiuse."
              : "Il listino è in preparazione."}
          {g.closed && !g.cancelled && (
            <button onClick={() => c.go("Risultati", g.id)}>
              Vedi risultati
            </button>
          )}
        </Empty>
      ) : (
        <>
          <div className="row my-4">
            <div className="flex flex-wrap gap-2">
              {previous?.choices && (
                <button onClick={() => draft({ ...previous.choices })}>
                  <Copy size={16} />
                  Copia GP precedente
                </button>
              )}
              {mine?.valid && (
                <button onClick={() => show(true)}>
                  <ReceiptText size={16} />
                  Ricevuta
                </button>
              )}
            </div>
            <small aria-live="polite">
              {status}{" "}
              {status.startsWith("Errore") && (
                <button onClick={() => draft(p)}>Riprova</button>
              )}
            </small>
          </div>
          {mine?.valid && (
            <p className="hint">
              Le modifiche alla bozza non sostituiscono la conferma del{" "}
              {date(mine.issued, true)}.
            </p>
          )}
          <div className="groups">
            {sections.map(([title, start, end], i) => (
              <section className="card" key={title}>
                <div className="row heading">
                  <h3>
                    <em>0{i + 1}</em> {title}
                  </h3>
                  <strong>
                    {costs.slice(start, end).reduce((a, b) => a + b)} cr
                  </strong>
                </div>
                {slots.slice(start, end).map(([k, label, pts], j) => {
                  const e = byId(g.entries, p[k]);
                  return (
                    <div key={k} className="slot">
                      <div className="row">
                        <label htmlFor={k}>{label}</label>
                        <small>+{pts} pt</small>
                      </div>
                      <button
                        id={k}
                        disabled={busy}
                        aria-label={label}
                        onClick={() => {
                          search("");
                          pick(k);
                        }}
                        className={"field " + (p[k] ? "chosen" : "")}
                      >
                        <span>
                          {e?.name ||
                            p[k] ||
                            (k === "team"
                              ? "Scegli costruttore"
                              : "Scegli pilota")}
                          {e?.team && (
                            <small>{byId(g.entries, e.team)?.name}</small>
                          )}
                        </span>
                        <b>{e && costs[start + j] + " cr"}</b>
                        <ChevronDown size={16} />
                      </button>
                      {p[k] && errors[k] && (
                        <small className="error">{errors[k]}</small>
                      )}
                    </div>
                  );
                })}
              </section>
            ))}
          </div>
          <details className="card">
            <summary>
              Consegne della lega ·{" "}
              {s.tickets.filter((t) => t.gp === g.id && t.valid).length}{" "}
              confermate
            </summary>
            {s.members
              .filter((m) => g.participants?.includes(m.id))
              .map((m) => (
                <div className="row detail" key={m.id}>
                  <span>{m.team}</span>
                  <b>
                    {s.tickets.some(
                      (t) => t.member === m.id && t.gp === g.id && t.valid,
                    )
                      ? "Consegnata"
                      : "In attesa"}
                  </b>
                </div>
              ))}
          </details>
          <div className="bottomSpace" />
          <div className="confirmBar">
            <div className="wrap">
              {warning && <p className="error">{warning}</p>}
              {total > g.budget && (
                <p className="error">
                  Riduci la spesa di {total - g.budget} crediti.
                </p>
              )}
              <div className="row">
                <div>
                  <small>Crediti rimasti</small>
                  <strong className={total > g.budget ? "error" : ""}>
                    {g.budget - total} <small>/ {g.budget}</small>
                  </strong>
                </div>
                <div>
                  <small>Scelte</small>
                  <strong>
                    {filled}
                    <small> / 10</small>
                  </strong>
                </div>
                <button
                  disabled={busy || !valid}
                  className="primary"
                  onClick={confirm}
                >
                  <Check size={18} />
                  {busy ? "Invio…" : "Conferma"}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
      <dialog
        ref={dialog}
        onCancel={() => {
          pick(undefined);
          show(false);
        }}
      >
        <div className="row">
          <h3>{current?.[1] || "Ricevuta"}</h3>
          <button
            aria-label="Chiudi"
            onClick={() => {
              pick(undefined);
              show(false);
            }}
          >
            <X size={18} />
          </button>
        </div>
        {current && active ? (
          <>
            <label className="search">
              <Search size={17} />
              <input
                autoFocus
                aria-label="Cerca"
                placeholder="Cerca nome o squadra"
                value={text}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            <div className="choices">
              {p[active] && (
                <button
                  className="text"
                  onClick={() => {
                    const next = { ...p };
                    delete next[active];
                    draft(next);
                  }}
                >
                  Rimuovi scelta
                </button>
              )}
              {matches.map((e) => (
                <button
                  className="linkrow"
                  key={e.id}
                  onClick={() => draft({ ...p, [active]: e.id })}
                >
                  <span>
                    {p[active] === e.id ? "✓ " : ""}
                    {e.name}
                    <small>{byId(g.entries, e.team)?.name}</small>
                  </span>
                  <b>{price(e, current)} cr</b>
                </button>
              ))}
              {!matches.length && <p>Nessun risultato.</p>}
            </div>
          </>
        ) : (
          receipt &&
          mine?.valid && (
            <>
              <p className="success">
                <Save size={16} /> Line-up confermata
              </p>
              <p>
                {g.name} · {date(mine.issued, true)}
              </p>
              {slots.map(([k, label]) => (
                <div key={k} className="row detail">
                  <small>{label}</small>
                  <b>{display(g, mine.choices?.[k])}</b>
                </div>
              ))}
              <div className="row detail">
                <b>Totale</b>
                <strong>{mine.cost} crediti</strong>
              </div>
              <button
                onClick={() => {
                  draft({ ...mine.choices });
                  show(false);
                }}
                disabled={!ready}
                className="mt-4"
                hidden={!ready}
              >
                Ripristina come bozza
              </button>
            </>
          )
        )}
      </dialog>
    </>
  );
}
