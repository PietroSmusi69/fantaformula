"use client";
import { useEffect, useRef, useState } from "react";
import {
  House,
  CalendarDays,
  ClipboardList,
  ChartNoAxesColumn,
  Settings2,
  BookOpen,
  LogOut,
  Menu,
  X,
  ChevronRight,
  RefreshCw,
} from "lucide-react";
import { type State } from "../src/game";
import {
  api,
  Badge,
  Brand,
  HttpError,
  Upload,
  type Context,
  type Input,
} from "./ui";
import { Home, Calendar, Results, Ranking, Rules } from "./views";
import Lineup from "./lineup";
import Admin from "./admin";
const nav = [
  ["Home", House],
  ["Line-up", ClipboardList],
  ["Calendario", CalendarDays],
  ["Classifica", ChartNoAxesColumn],
  ["Regolamento", BookOpen],
  ["Admin", Settings2],
] as const;
function Auth({ enter }: { enter: () => Promise<void> }) {
  const [mode, set] = useState("login"),
    [email, setEmail] = useState(""),
    [password, setPass] = useState(""),
    [code, setCode] = useState(""),
    [token, setToken] = useState(""),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  useEffect(() => {
    const c = new URLSearchParams(location.hash.slice(1)).get("invito");
    if (c) {
      setCode(c);
      set("register");
      history.replaceState(null, "", "/");
    }
  }, []);
  const verify = mode === "verify" || mode === "reset";
  const title: Record<string, string> = {
    login: "Accedi",
    register: "Registrati",
    verify: "Verifica email",
    recover: "Recupera password",
    reset: "Reimposta password",
  };
  function change(m: string) {
    set(m);
    setToken("");
    fail("");
  }
  return (
    <div className="auth">
      <section className="cover">
        <Brand />
        <div>
          <div className="kicker">Campionato privato</div>
          <h1>
            Il tuo muretto.
            <br />
            <em>La tua scuderia.</em>
          </h1>
          <p>10 scelte per Gran Premio. Fino a 56 punti per weekend.</p>
        </div>
      </section>
      <section className="authBox">
        <div>
          <div className="kicker">Area manager</div>
          <h2>{title[mode]}</h2>
          {verify && (
            <p>
              Inserisci il codice ricevuto su <b>{email}</b>. Controlla anche lo
              spam.
            </p>
          )}
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              wait(true);
              fail("");
              try {
                await api(mode, { email, password, code, token });
                if (mode === "register") change("verify");
                else if (mode === "recover") {
                  setPass("");
                  change("reset");
                } else await enter();
              } catch (err) {
                fail((err as Error).message);
              } finally {
                wait(false);
              }
            }}
          >
            {!verify && (
              <label>
                Email
                <input
                  type="email"
                  placeholder="nome@email.it"
                  autoComplete="email"
                  value={email}
                  required
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
            )}
            {verify && (
              <label>
                Codice email
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={token}
                  required
                  onChange={(e) => setToken(e.target.value.trim())}
                />
              </label>
            )}
            {mode !== "recover" && mode !== "verify" && (
              <label>
                {mode === "reset" ? "Nuova password" : "Password"}
                <input
                  type="password"
                  autoComplete={
                    mode === "login" ? "current-password" : "new-password"
                  }
                  minLength={10}
                  required
                  maxLength={128}
                  placeholder="Almeno 10 caratteri"
                  value={password}
                  onChange={(e) => setPass(e.target.value)}
                />
              </label>
            )}
            {mode === "register" && (
              <label>
                Codice invito
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value.trim())}
                />
                <small>Lascia vuoto solo per la prima attivazione admin.</small>
              </label>
            )}
            {mode === "login" && (
              <details open={!!code}>
                <summary>Hai un invito e un account già verificato?</summary>
                <label>
                  Codice invito
                  <input
                    value={code}
                    onChange={(e) => setCode(e.target.value.trim())}
                  />
                </label>
              </details>
            )}
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <button className="primary" disabled={busy}>
              {busy
                ? "Attendi…"
                : mode === "recover"
                  ? "Invia codice"
                  : title[mode]}{" "}
              <ChevronRight size={17} />
            </button>
          </form>
          <div className="row mt-4">
            {mode === "login" ? (
              <>
                <button className="text" onClick={() => change("register")}>
                  Registrati
                </button>
                <button className="text" onClick={() => change("recover")}>
                  Password dimenticata?
                </button>
              </>
            ) : (
              <button className="text" onClick={() => change("login")}>
                Torna all’accesso
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
function Profile({ c, logout }: { c: Context; logout: () => void }) {
  const m = c.s.me,
    [file, setFile] = useState<File>();
  return (
    <div className="narrow">
      <div className="row">
        <h1>{m.team ? "La mia scuderia" : "Crea la scuderia"}</h1>
        <Badge m={m} />
      </div>
      <form
        className="card stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const p = Object.fromEntries(new FormData(e.currentTarget));
          if (
            await c.save(
              "profile",
              { ...p, remove: !!p.remove },
              "Scuderia salvata",
            )
          ) {
            if (file) await c.save("upload", {}, "Logo aggiornato", file);
            c.go("Home");
          }
        }}
      >
        <label>
          Nome scuderia
          <input
            name="team"
            defaultValue={m.team || ""}
            required
            minLength={2}
            maxLength={42}
          />
        </label>
        <label>
          Nome pubblico del manager
          <input
            name="manager"
            defaultValue={m.manager}
            required
            minLength={2}
            maxLength={38}
          />
        </label>
        <label>
          Colore
          <input type="color" name="color" defaultValue={m.color} />
        </label>
        <Upload onFile={setFile} />
        {m.logo && !file && (
          <label>
            <input name="remove" type="checkbox" /> Ripristina stemma con
            iniziali
          </label>
        )}
        <button className="primary">Salva scuderia</button>
      </form>
      <button className="mt-4" onClick={logout}>
        <LogOut size={16} />
        Esci
      </button>
    </div>
  );
}
export default function App() {
  const [s, set] = useState<State | null>(),
    [page, setPage] = useState("Home"),
    [gp, setGP] = useState(""),
    [offset, clock] = useState(0),
    [message, notify] = useState(""),
    [busy, wait] = useState(false),
    [menu, toggle] = useState(false),
    [fatal, fail] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function toast(msg: string) {
    clearTimeout(timer.current);
    notify(msg);
    timer.current = setTimeout(() => notify(""), 5500);
  }
  async function refresh(year?: number) {
    try {
      const state = await api<State>("state", { year });
      set(state);
      clock(Date.parse(state.now) - Date.now());
      fail("");
    } catch (e) {
      if (e instanceof HttpError && [401, 403].includes(e.status)) {
        set(null);
        if (e.status === 403) toast(e.message);
      } else if (s) toast((e as Error).message);
      else fail((e as Error).message);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  function go(p: string, id = "") {
    setPage(p);
    setGP(id);
    toggle(false);
    window.scrollTo(0, 0);
  }
  const logout = async () => {
    try {
      await api("logout");
      set(null);
      go("Home");
    } catch {
      toast("Riprova l’uscita.");
    }
  };
  const gps = s?.gps || [],
    next = gps.find((x) => x.opened && !x.closed) || gps.find((x) => !x.closed),
    last = gps.filter((x) => x.closed && !x.cancelled).at(-1);
  const g =
    gps.find((x) => x.id === gp) ||
    (page === "Risultati" ? last : next) ||
    last ||
    gps[0];
  useEffect(() => {
    if (!g?.deadline || g.closed) return;
    const ms = Date.parse(g.deadline) - Date.now() - offset;
    if (ms > 2000000000) return;
    const t = setTimeout(() => void refresh(s?.year), Math.max(500, ms + 200));
    return () => clearTimeout(t);
  }, [g?.deadline, g?.closed, offset, s?.year]);
  const popup = message ? (
    <div className="toast" role="status" onClick={() => notify("")}>
      {message}
    </div>
  ) : null;
  if (fatal)
    return (
      <div className="loading">
        {fatal}
        <button onClick={() => location.reload()}>Riprova</button>
      </div>
    );
  if (s === undefined)
    return (
      <div className="loading">
        <Brand />
        Caricamento…
      </div>
    );
  if (!s)
    return (
      <>
        <Auth enter={() => refresh()} />
        {popup}
      </>
    );
  async function save(a: string, b: Input, msg = "Salvato", file?: File) {
    wait(true);
    try {
      await api(a, b, file);
      await refresh(a === "settings" ? undefined : s?.year);
      toast(msg);
      return true;
    } catch (e) {
      toast((e as Error).message);
      if (e instanceof HttpError && [409, 401].includes(e.status))
        await refresh(s?.year);
      return false;
    } finally {
      wait(false);
    }
  }
  const c: Context = {
    s,
    g,
    go,
    offset,
    toast,
    refresh,
    save,
    draft: (id, p) =>
      set((old) => {
        if (!old || old.me.id !== s.me.id || old.year !== s.year) return old;
        const own = old.tickets.find(
          (t) => t.gp === id && t.member === s.me.id,
        );
        return {
          ...old,
          tickets: [
            ...old.tickets.filter((t) => t !== own),
            { gp: id, member: s.me.id, valid: false, ...own, draft: p },
          ],
        };
      }),
    mine: s.tickets.find((t) => t.gp === g?.id && t.member === s.me.id),
  };
  const section = !s.me.team ? "Profilo" : page;
  const links = nav
    .filter(([p]) => p !== "Admin" || s.me.admin)
    .map(([p, Icon]) => (
      <button
        key={p}
        className={p === section ? "active" : ""}
        onClick={() => go(p)}
      >
        <Icon size={18} />
        {p}
      </button>
    ));
  return (
    <>
      <header>
        <div className="wrap">
          <button
            className="text"
            aria-label="Pagina iniziale"
            onClick={() => go("Home")}
          >
            <Brand />
          </button>
          <nav className="desktop">{links}</nav>
          <div className="flex items-center gap-2">
            <select
              aria-label="Stagione"
              className="year"
              value={s.year}
              onChange={(e) => {
                go("Home");
                void refresh(+e.target.value);
              }}
            >
              {s.years.map((y) => (
                <option key={y}>{y}</option>
              ))}
            </select>
            <button
              aria-label="Profilo"
              className="text"
              onClick={() => go("Profilo")}
            >
              <Badge m={s.me} />
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        <div className="row league">
          <span>
            {s.league.logo && (
              <img alt="" src={"/api/logo?id=" + s.league.logo} />
            )}{" "}
            {s.league.name} <i>/</i> {s.year}
          </span>
          <button
            aria-label="Aggiorna"
            className="text"
            onClick={() => void refresh(s.year)}
          >
            <RefreshCw size={15} /> Aggiorna
          </button>
        </div>
        {section === "Profilo" ? (
          <Profile c={c} logout={logout} />
        ) : section === "Home" ? (
          <Home c={c} />
        ) : section === "Line-up" ? (
          <Lineup key={g?.id} c={c} />
        ) : section === "Calendario" ? (
          <Calendar c={c} />
        ) : section === "Risultati" ? (
          <Results key={g?.id} c={c} />
        ) : section === "Classifica" ? (
          <Ranking c={c} />
        ) : section === "Admin" && s.me.admin ? (
          <Admin c={c} />
        ) : (
          <Rules />
        )}
        <footer>
          Orari di Roma · Gioco gratuito tra amici · Progetto indipendente
        </footer>
      </main>
      <nav className="mobile">
        {links.slice(0, 4)}
        <button onClick={() => toggle(!menu)}>
          {menu ? <X size={18} /> : <Menu size={18} />}Altro
        </button>
      </nav>
      {menu && (
        <nav className="more">
          {links.slice(4)}
          <button onClick={() => go("Profilo")}>Profilo</button>
          <button onClick={logout}>Esci</button>
        </nav>
      )}
      {busy && (
        <div className="blocker" role="status">
          Salvataggio…
        </div>
      )}
      {popup}
    </>
  );
}
