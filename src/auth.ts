import { cookies } from "next/headers";
import { createHash } from "node:crypto";
import { z } from "zod";
import { env, ensure, Failure, tx, one, log } from "./db";
import type { Team } from "./game";

export const digest = (s: string) =>
  createHash("sha256").update(s).digest("hex");
type User = { id: string; email: string; email_confirmed_at?: string };
type Session = { user: User; access_token: string; refresh_token: string };
const base = () => env("SUPABASE_URL").replace(/\/$/, "");
async function auth(
  path: string,
  body?: unknown,
  token?: string,
  method?: string,
) {
  const res = await fetch(base() + "/auth/v1/" + path, {
    method: method ?? (body ? "POST" : "GET"),
    headers: {
      apikey: env("SUPABASE_PUBLISHABLE_KEY"),
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    if (res.status === 429)
      throw new Failure("Troppi tentativi. Attendi prima di riprovare.", 429);
    if (res.status >= 500)
      throw new Failure(
        "Servizio di autenticazione non disponibile. Controlla SMTP e configurazione.",
        503,
      );
    throw new Failure(
      path === "user"
        ? "Sessione scaduta. Accedi di nuovo."
        : "Verifica email, password o codice. Controlla anche se l’email è confermata.",
      401,
    );
  }
  return res.status === 204 ? {} : res.json();
}
async function set(s?: Session) {
  const jar = await cookies();
  for (const [name, value] of [
    ["ff_access", s?.access_token],
    ["ff_refresh", s?.refresh_token],
  ]) {
    jar.set(name!, value || "", {
      httpOnly: true,
      secure: env("SITE_URL").startsWith("https:"),
      path: "/",
      sameSite: "lax",
      maxAge: value ? 60 * 60 * 24 * 60 : 0,
    });
  }
}
export async function identity() {
  const jar = await cookies(),
    access = jar.get("ff_access")?.value,
    refresh = jar.get("ff_refresh")?.value;
  ensure(access && refresh, "Accedi per continuare.", 401);
  let user: User;
  try {
    user = await auth("user", undefined, access);
  } catch (e) {
    if (!(e instanceof Failure && e.status === 401)) throw e;
    const s: Session = await auth("token?grant_type=refresh_token", {
      refresh_token: refresh,
    });
    await set(s);
    user = s.user;
  }
  ensure(
    user?.id && user.email_confirmed_at,
    "Verifica l’email prima di entrare.",
    401,
  );
  return user.id;
}
function owner(email: string) {
  return email.toLowerCase() === env("ADMIN_EMAIL").toLowerCase();
}
export async function join(user: User, code: string) {
  ensure(user?.email_confirmed_at, "Verifica l’email prima di entrare.", 401);
  await tx(async (db) => {
    await db.query("select singleton from league for update");
    const old = await one<Team>(db, "select * from members where id=$1", [
      user.id,
    ]);
    if (old) {
      ensure(!old.suspended, "Account sospeso.", 403);
      return;
    }
    const admin =
      owner(user.email) &&
      !(await one(db, "select id from members where admin"));
    if (!admin) {
      const inv = await one(
        db,
        "update invites set uses=uses+1 where digest=$1 and not revoked and uses<cap and expires>clock_timestamp() returning id",
        [digest(code)],
      );
      ensure(
        inv,
        "Invito non valido, scaduto o esaurito. Inserisci un codice valido nella pagina Accedi.",
        403,
      );
    }
    const m = await one<Team>(
      db,
      "insert into members(id,admin) values($1,$2) returning *",
      [user.id, admin],
    );
    await log(
      db,
      m,
      "Ingresso",
      null,
      admin ? "Amministratore" : "Membro",
      admin ? "Prima attivazione" : "Invito verificato",
    );
  });
}
export async function account(action: string, input: Record<string, unknown>) {
  if (action === "logout") {
    const token = (await cookies()).get("ff_access")?.value;
    if (token) await auth("logout?scope=local", {}, token).catch(() => null);
    await set();
    return {};
  }
  const email = z.email().max(254).parse(input.email).toLowerCase();
  const code = z
    .string()
    .trim()
    .max(100)
    .parse(input.code ?? "");
  if (action === "recover") {
    await auth("recover", { email });
    return {};
  }
  const password = z.string().min(10).max(128).parse(input.password);
  if (action === "register") {
    if (!owner(email))
      ensure(
        await tx((db) =>
          one(
            db,
            "select id from invites where digest=$1 and not revoked and uses<cap and expires>now()",
            [digest(code)],
          ),
        ),
        "Inserisci un invito valido.",
      );
    await auth("signup", { email, password });
    return {};
  }
  const s: Session =
    action === "login"
      ? await auth("token?grant_type=password", { email, password })
      : await auth("verify", {
          email,
          token: z
            .string()
            .regex(/^\d{6,10}$/)
            .parse(input.token),
          type: action === "reset" ? "recovery" : "signup",
        });
  if (action === "reset")
    await auth("user", { password }, s.access_token, "PUT");
  await join(s.user, code);
  await set(s);
  return {};
}
export async function storage(path: string, body?: Uint8Array) {
  const key = env("SUPABASE_SECRET_KEY");
  const r = await fetch(
    base() +
      "/storage/v1/object/" +
      (body ? "" : "authenticated/") +
      "ff-badges/" +
      path,
    {
      method: body ? "POST" : "GET",
      headers: {
        apikey: key,
        ...(key.startsWith("ey") ? { Authorization: "Bearer " + key } : {}),
        "Content-Type": "image/webp",
      },
      body: body ? new Blob([new Uint8Array(body)]) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    },
  );
  ensure(r.ok, "Logo non disponibile. Controlla lo spazio dei loghi.", 502);
  return r;
}
