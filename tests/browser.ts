// Test isolato. Autenticazione ed archivio simulati SOLO in questo processo locale.
import { chromium, type Page } from "playwright-core";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import sharp from "sharp";
import { DateTime } from "luxon";
import { database, entries, picks } from "./support";
import { slots, byId } from "../src/game";
const url = "http://127.0.0.1:3838",
  email = "manager@example.org",
  pass = randomUUID();
const large = { width: 1400, height: 940 },
  small = { width: 375, height: 812 };
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
async function test() {
  const { client, stop } = await database(54840);
  const users = new Map<
    string,
    { id: string; email: string; email_confirmed_at?: string }
  >();
  const images = new Map<string, Buffer>();
  const stub = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const data = Buffer.concat(chunks),
      route = req.url || "";
    if (route.startsWith("/storage/")) {
      if (req.method === "POST") {
        images.set(route, data);
        res.end("{}");
      } else res.end(images.get(route.replace("/authenticated/", "/")));
      return;
    }
    const b = JSON.parse(data.toString() || "{}");
    function json(item: unknown) {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(item));
    }
    if (route === "/auth/v1/signup") {
      const u = { id: randomUUID(), email: b.email };
      users.set(b.email, u);
      await client.query("insert into auth.users values($1)", [u.id]);
      return json(u);
    }
    if (route === "/auth/v1/user")
      return json(
        [...users.values()].find(
          (x) => "Bearer " + x.id === req.headers.authorization,
        ),
      );
    if (route.startsWith("/auth/v1/logout")) return json({});
    const user = users.get(b.email);
    if (
      user &&
      ((route === "/auth/v1/verify" && b.token === "123456") ||
        (route.startsWith("/auth/v1/token") && b.password === pass))
    ) {
      user.email_confirmed_at = new Date().toISOString();
      return json({ user, access_token: user.id, refresh_token: randomUUID() });
    }
    res.statusCode = 400;
    json({});
  });
  await new Promise<void>((r) => stub.listen(3839, "127.0.0.1", r));
  const server = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      "3838",
    ],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        ADMIN_EMAIL: email,
        SITE_URL: url,
        SUPABASE_URL: "http://127.0.0.1:3839",
        SUPABASE_PUBLISHABLE_KEY: randomUUID(),
        SUPABASE_SECRET_KEY: randomUUID(),
        CRON_SECRET: randomUUID(),
      },
    },
  );
  const browser = await chromium
    .launch({
      executablePath: process.env.CHROME_BIN || undefined,
      args: ["--disable-dev-shm-usage"],
    })
    .catch(async (e) => {
      server.kill();
      stub.close();
      await stop();
      throw e;
    });
  mkdirSync("test-output", { recursive: true });
  let page: Page | undefined;
  const errors: string[] = [];
  try {
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(url)).ok) break;
      } catch {}
      await delay(400);
    }
    assert.equal(
      (await fetch(url + "/api/cron", { method: "POST" })).status,
      403,
    );
    const pages: Page[] = [];
    for (const [i, name] of [
      "Scuderia Aurora",
      "Vento Corse",
      "Freccia Rossa",
    ].entries()) {
      const p = await browser.newPage({ viewport: i === 1 ? small : large });
      page = p;
      pages.push(p);
      p.setDefaultTimeout(7500);
      p.on("pageerror", (err) => errors.push(err.message));
      p.on("dialog", (d) => d.accept());
      const code = i ? await pages[0].locator("code").innerText() : "";
      await p.goto(url + (code ? "/#invito=" + code : ""));
      if (!i) {
        await button(p, "Registrati").waitFor();
        await p.screenshot({ path: "test-output/accesso.png" });
        await button(p, "Registrati").click();
      } else await p.getByLabel("Codice invito").waitFor();
      await p
        .getByLabel("Email", { exact: true })
        .fill(i ? "amico" + i + "@example.org" : email);
      await p.getByLabel("Password", { exact: true }).fill(pass);
      await button(p, "Registrati").click();
      await p.getByLabel("Codice email").fill("123456");
      await button(p, "Verifica email").click();
      await p.getByLabel("Nome scuderia").fill(name);
      await p
        .getByLabel("Nome pubblico del manager")
        .fill(["Leo", "Sara", "Marco"][i]);
      if (i === 1)
        await p.locator("input[type=file]").setInputFiles({
          name: "logo.png",
          mimeType: "image/png",
          buffer: await sharp({
            create: {
              width: 50,
              height: 50,
              channels: 3,
              background: "#66ccff",
            },
          })
            .png()
            .toBuffer(),
        });
      await button(p, "Salva scuderia").click();
      await p.getByText(/Bentornato/).waitFor();
      if (!i) {
        await button(p, "Admin").click();
        await p
          .locator("main")
          .getByText("Calendario", { exact: true })
          .click();
        await p
          .getByLabel("Gran Premio", { exact: true })
          .fill("Gran Premio d’Italia");
        await p
          .getByLabel("Circuito", { exact: true })
          .fill("Autodromo Nazionale Monza");
        await p.getByLabel("ID circuito Jolpica").fill("monza");
        for (const [label, days] of [
          ["Qualifica principale", 1],
          ["Gara", 2],
        ] as const)
          await p
            .getByLabel(label, { exact: true })
            .fill(
              DateTime.now()
                .setZone("Europe/Rome")
                .plus({ days })
                .toFormat("yyyy-MM-dd'T'HH:mm"),
            );
        await button(p, "Salva GP").click();
        await p.getByText("Modifica GP", { exact: true }).waitFor();
        await client.query("update ff.gps set entries=$1", [
          JSON.stringify(entries),
        ]);
        await p.reload();
        await button(p, "Admin").click();
        await button(p, "Listino").click();
        await button(p, "Anteprima impatto").click();
        await button(p, "Salva e apri GP").click();
        await p.getByText("Listino aperto").waitFor();
        await button(p, "Inviti e membri").click();
        await p.getByLabel("Utilizzi massimi").fill("2");
        await button(p, "Crea invito").click();
        await p.locator("code").waitFor();
      }
    }
    assert.equal(images.size, 1);
    for (const [i, p] of pages.entries()) {
      page = p;
      await p.reload();
      await button(p, "Schiera la scuderia").waitFor();
      await p.screenshot({ path: "test-output/home" + i + ".png" });
      await button(p, "Schiera la scuderia").click();
      for (const [k, l] of slots) {
        await button(p, l).click();
        const name = byId(entries, picks[k])!.name;
        await p
          .getByRole("dialog")
          .locator("button.linkrow")
          .filter({ hasText: name })
          .first()
          .click();
      }
      await p.getByText("Bozza salvata").waitFor();
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await p.screenshot({
        path: "test-output/lineup" + i + ".png",
        fullPage: true,
      });
      await button(p, "Conferma").click();
      await p.getByText("Line-up confermata").waitFor();
      await button(p, "Chiudi").click();
      await p.setViewportSize(i === 1 ? large : small);
      await p.reload();
      await button(p, "Line-up").click();
      await button(p, "Ricevuta").click();
      await p.getByText("Line-up confermata").waitFor();
      await button(p, "Chiudi").click();
      await button(p, "Conferma").click();
      await p.getByText("Line-up confermata").waitFor();
      await button(p, "Chiudi").click();
      console.log("Consegna e riconferma su entrambe le dimensioni · " + i);
    }
    await client.query(
      "update ff.gps set deadline=now()-interval '10 seconds'",
    );
    page = pages[0];
    await page.reload();
    await button(page, "Altro").click();
    await button(page, "Admin").click();
    await button(page, "Risultati").click();
    await page.locator('select[name="value"]').selectOption("a");
    await page.getByLabel("Motivo", { exact: true }).fill("Verifica del podio");
    await button(page, "Correggi risultato").click();
    await page.getByText("Protetto · Admin").first().waitFor();
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    for (const p of pages) {
      page = p;
      await p.reload();
      await button(p, "Calendario").click();
      await button(p, "Risultati").click();
      await p.getByLabel("Seconda scuderia").selectOption({ index: 1 });
      await p.getByText("Classifica GP").waitFor();
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await button(p, "Classifica").click();
      await p.getByText("Storico GP").waitFor();
      await button(p, "Profilo").click();
      await button(p, "Esci").click();
      await button(p, "Accedi").waitFor();
    }
    page = pages[0];
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(pass);
    await button(page, "Accedi").click();
    await page.getByText(/Bentornato/).waitFor();
    await button(page, "Calendario").click();
    await button(page, "Risultati").click();
    await page.getByText("30 pt", { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log("Confronto, classifica, persistenza, logo e uscita OK");
  } catch (e) {
    if (page) {
      await page.screenshot({ path: "test-output/error.png" });
      console.log((await page.locator("body").innerText()).slice(-900));
    }
    throw e;
  } finally {
    await browser.close();
    server.kill();
    stub.close();
    await stop();
  }
}
test().catch((e) => {
  console.error(e);
  process.exit(1);
});
