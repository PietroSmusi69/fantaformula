import { useEffect, useState } from "react";
import { Timer, ChevronRight, CheckCircle2, Flag } from "lucide-react";
import { date, type GP, type State, type Team, type Ticket } from "../src/game";
export type Input = Record<string, unknown>;
export class HttpError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export async function api<T = Input>(
  action: string,
  body: Input = {},
  file?: File,
) {
  let response: Response;
  try {
    response = await fetch(
      file ? "/api/logo" + (body.league ? "?league" : "") : "/api/action",
      {
        method: "POST",
        headers: { "Content-Type": file ? file.type : "application/json" },
        body: file || JSON.stringify({ ...body, action }),
      },
    );
  } catch {
    throw new HttpError("Connessione assente. Riprova.", 0);
  }
  const data = await response
    .json()
    .catch(() => ({ error: "Risposta non disponibile. Riprova." }));
  if (!response.ok || data.error)
    throw new HttpError(data.error, response.status);
  return data as T;
}
export type Context = {
  s: State;
  g?: GP;
  mine?: Ticket;
  go: (page: string, gp?: string) => void;
  save: (a: string, b: Input, msg?: string, file?: File) => Promise<boolean>;
  refresh: (year?: number) => Promise<void>;
  draft: (gp: string, p: import("../src/game").Picks) => void;
  toast: (msg: string) => void;
  offset: number;
};
export function Brand() {
  return (
    <div className="brand">
      <img src="/mark.svg" alt="" width="44" height="33" />
      FANTA<span>F1</span>
    </div>
  );
}
export function Badge({ m }: { m: Team }) {
  return (
    <span
      className="badge"
      style={{
        background: m.color + "24",
        borderColor: m.color,
        color: m.color,
      }}
    >
      {m.logo ? (
        <img src={"/api/logo?id=" + m.logo} alt="" />
      ) : (
        <b>
          {m.team
            ?.split(/\s/)
            .map((x) => x[0])
            .join("")
            .toUpperCase()
            .slice(0, 3) || "FF"}
        </b>
      )}
    </span>
  );
}
export function Countdown({ g, offset }: { g: GP; offset: number }) {
  const [now, set] = useState(Date.now() + offset);
  useEffect(() => {
    const t = setInterval(() => set(Date.now() + offset), 1000);
    return () => clearInterval(t);
  }, [offset]);
  const n = Math.max(0, Math.ceil((Date.parse(g.deadline || "") - now) / 1000));
  return (
    <div className="count">
      <Timer size={18} />
      {g.closed || n === 0
        ? "Consegne chiuse"
        : !g.deadline
          ? "Orario da definire"
          : [
              Math.floor(n / 86400),
              Math.floor(n / 3600) % 24,
              Math.floor(n / 60) % 60,
              n % 60,
            ].map((x, i) => (
              <span key={i}>
                {String(x).padStart(2, "0")}
                <small>{["g", "h", "m", "s"][i]}</small>
              </span>
            ))}
    </div>
  );
}
export function Status({ g, t }: { g: GP; t?: Ticket }) {
  const txt = g.cancelled
    ? "Annullato"
    : g.closed
      ? t?.valid
        ? "Consegnata"
        : "Chiuso"
      : !g.opened
        ? "In preparazione"
        : t?.valid
          ? "Confermata"
          : t?.issued
            ? "Da riconfermare"
            : t?.draft
              ? "Bozza"
              : "Da schierare";
  return (
    <span className={"status " + (t?.valid && !g.cancelled ? "ok" : "")}>
      {t?.valid && !g.cancelled ? <CheckCircle2 size={14} /> : <i />}
      {txt}
    </span>
  );
}
export function SelectGP({ c, page }: { c: Context; page: string }) {
  return (
    <select
      className="pickGP"
      aria-label="Seleziona Gran Premio"
      value={c.g?.id || ""}
      onChange={(e) => c.go(page, e.target.value)}
    >
      {c.s.gps.map((g) => (
        <option key={g.id} value={g.id}>
          {g.round} · {g.name}
        </option>
      ))}
    </select>
  );
}
export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="card empty">
      <Flag size={28} />
      {children}
    </div>
  );
}
export function Schedule({ g }: { g: GP }) {
  return (
    <div className="schedule">
      {[
        ["Qualifica", g.qual],
        ["Gara", g.race],
      ].map(([l, x]) => (
        <div key={l}>
          <small>{l}</small>
          <strong>{date(x)}</strong>
        </div>
      ))}
    </div>
  );
}
export function LinkRow({
  title,
  text,
  onClick,
}: {
  title: string;
  text: string;
  onClick: () => void;
}) {
  return (
    <button className="linkrow" onClick={onClick}>
      <span>
        {title}
        <small>{text}</small>
      </span>
      <ChevronRight size={17} />
    </button>
  );
}
export function Upload({ onFile }: { onFile: (f?: File) => void }) {
  const [src, set] = useState("");
  useEffect(
    () => () => {
      if (src) URL.revokeObjectURL(src);
    },
    [src],
  );
  return (
    <label>
      Logo · PNG, JPEG o WebP fino a 2 MB
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && f.size > 2097152) {
            e.target.value = "";
            alert("Scegli un’immagine fino a 2 MB.");
            onFile();
            set("");
            return;
          }
          set(f ? URL.createObjectURL(f) : "");
          onFile(f);
        }}
      />
      {src && <img className="preview" alt="Anteprima logo" src={src} />}
    </label>
  );
}
