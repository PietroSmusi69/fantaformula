import { ZodError } from "zod";
import { ensure, env, Failure } from "./db";
export function sameSite(req: Request) {
  ensure(
    req.headers.get("origin") === new URL(env("SITE_URL")).origin,
    "Usa l’indirizzo ufficiale della lega.",
    403,
  );
}
export function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
export function problem(error: unknown) {
  if (error instanceof Failure)
    return json({ error: error.message }, error.status);
  if (error instanceof ZodError)
    return json(
      {
        error:
          "Controlla il campo " +
          (error.issues[0]?.path?.join(" · ") || "richiesto") +
          ".",
      },
      400,
    );
  if (error instanceof Error && error.message.includes("GP_CLOSED"))
    return json({ error: "Scadenza superata. GP bloccato." }, 409);
  if (error instanceof Error && "code" in error && error.code === "23505")
    return json({ error: "Nome o identificativo già in uso." }, 409);
  console.error(
    "Operazione fallita",
    error instanceof Error && "code" in error ? error.code : "servizio",
  );
  return json(
    {
      error:
        "Operazione non riuscita. Controlla rete, servizi e configurazione e riprova.",
    },
    500,
  );
}
