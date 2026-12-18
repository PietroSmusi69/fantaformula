# Metti online FantaF1 da Windows 11

## 1. Prima di iniziare

Per una piccola lega privata gratuita usa **Supabase Free** per database, accessi, loghi e programmazione, **Vercel Hobby** per il sito personale e **Resend Free** per le email. Crea gli account in quest’ordine su [Supabase](https://supabase.com/dashboard), [Vercel](https://vercel.com/signup) e [Resend](https://resend.com/signup).

**Serve un dominio di cui puoi modificare i DNS per inviare le email con Resend.** Puoi usare un dominio che possiedi già. Se devi registrarlo, considera il prezzo iniziale e il rinnovo del tuo fornitore. Il sito può restare sull’indirizzo gratuito di Vercel. Il mittente di prova di Resend e il servizio email predefinito di Supabase sono limitati e non bastano per invitare gli amici.

- Gli inviti sono codici o link che condividi tu. L’email serve per la verifica e il recupero della password. Il piano gratuito di Resend prevede 100 email al giorno e 3.000 al mese. Attivando SMTP dal pannello di Supabase il limite iniziale è 30 email all’ora. Distribuisci gli inviti se necessario.
- La sincronizzazione usa Supabase Cron ogni 30 minuti. Lascia attivo il progetto Supabase e mantieni le risorse entro le quote gratuite. Se il progetto viene messo in pausa, riattivalo dal pannello e controlla il job prima del GP. Un piano a pagamento è facoltativo per esigenze di continuità o quote superiori.
- Non servono chiavi per Jolpica e F1DB. Usa l’app a scopo privato e gratuito. Lascia visibili i crediti delle fonti nel Regolamento.

## 2. Prepara il computer

1. Installa **Node.js 24 per Windows x64**. Nella [cartella ufficiale di Node 24](https://nodejs.org/dist/latest-v24.x/) scegli il file che termina in `-x64.msi`. Mantieni le opzioni predefinite, incluso npm.
2. In Esplora file, fai clic destro sull’archivio e scegli **Estrai tutto**. Apri la cartella interna **FantaF1**, quella che contiene `package.json`, `app` e `sql`. Clicca nella barra dell’indirizzo, scrivi `powershell` e premi Invio. Non servono privilegi di amministratore.
3. Copia questi comandi una riga per volta. Lascia aperta la finestra per i passaggi successivi.

```powershell
node --version
npm.cmd ci
npm.cmd run build
```

Il primo comando deve mostrare `v24.` seguito dal numero di versione. Al termine della compilazione vedrai le pagine del sito. Non pubblicare se compare un errore rosso.

## 3. Crea il database e lo spazio dei loghi

1. In Supabase scegli **New project**, scegli l’organizzazione gratuita, un nome e una regione europea vicina. Genera una password lunga. Per evitare problemi nell’indirizzo di connessione, puoi generarne una alfanumerica negli appunti con il comando seguente. Incollala nel campo **Database password** e conservala in un gestore di password.

```powershell
Set-Clipboard -Value ("Ff7" + [guid]::NewGuid().ToString("N"))
```

2. Attendi che il progetto sia pronto. Apri **SQL Editor → New query**. Esegui il primo comando qui sotto in PowerShell, poi incolla il testo nell’editor SQL con Ctrl+V e premi **Run**. Aspetta il messaggio di successo.
3. Ripeti in una nuova query vuota per la seconda e la terza riga, sempre nell’ordine indicato. Esegui ciascun file una sola volta su un progetto nuovo.

```powershell
Get-Content .\sql\01_lega.sql -Raw -Encoding UTF8 | Set-Clipboard
Get-Content .\sql\02_loghi.sql -Raw -Encoding UTF8 | Set-Clipboard
Get-Content .\sql\03_cron.sql -Raw -Encoding UTF8 | Set-Clipboard
```

4. In **Storage → Buckets** verifica che esista `ff-badges` e che sia privato. In **Table Editor** scegli lo schema `ff` per vedere le tabelle. Mantieni lo schema privato e non esporlo nelle impostazioni Data API.
5. Con **Connect → Transaction pooler** copia l’indirizzo che termina con `:6543/postgres`. Sostituisci tutto il segnaposto della password, comprese le parentesi quadre, con la password del database. Userai questa stringa per `DATABASE_URL`. Non aggiungere opzioni alla fine.
6. In **Database → Settings → SSL Configuration** scarica il certificato CA. Aprilo con Blocco note e copia l’intero testo, incluse le righe BEGIN e END CERTIFICATE. Conservalo per `DATABASE_CA`.
7. In **Project Settings → API Keys** recupera la chiave pubblicabile e crea una chiave segreta dedicata a FantaF1. Da **Connect** o **Data API** copia anche il **Project URL**. Non condividere la chiave segreta con gli amici.

## 4. Abilita le email

1. In Resend apri **Domains → Add Domain**. Scegli per esempio un sottodominio `posta` del tuo dominio. Nel pannello DNS del tuo fornitore aggiungi i record indicati da Resend rispettando nome, tipo, valore e priorità. Non eliminare i record già usati dalla tua posta. Premi **Verify** e attendi **Verified**.
2. In Resend, sotto **API Keys**, crea una chiave per l’invio dal dominio verificato. Copiala subito.
3. In Supabase apri **Authentication → Emails → SMTP Settings** e attiva **Custom SMTP**. Imposta i campi della tabella, poi salva.

| Campo | Valore |
| --- | --- |
| Sender email | Un indirizzo del dominio esatto verificato, per esempio `lega@posta.tuodominio.it` se hai verificato `posta.tuodominio.it` |
| Sender name | FantaF1 |
| Host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | La chiave API di Resend |

4. In **Authentication → Sign In / Providers** abilita l’accesso Email con password, le nuove registrazioni e **Confirm email**. La lega controlla gli inviti all’ingresso. Imposta una lunghezza minima di 10 caratteri. Lascia disattivato l’accesso anonimo.
5. Apri **Authentication → Emails → Templates**. Sostituisci il corpo di **Confirm signup** con il testo qui sotto e salva. Il codice tra doppie graffe deve restare identico.

```html
<h2>Conferma la tua email per FantaF1</h2>
<p>Inserisci questo codice nella pagina di registrazione.</p>
<p><strong>{{ .Token }}</strong></p>
<p>Se non hai fatto tu la richiesta, ignora questa email.</p>
```

6. Ripeti per **Reset password** o **Recovery** con il testo seguente.

```html
<h2>Ripristina la password di FantaF1</h2>
<p>Inserisci questo codice nella pagina di recupero.</p>
<p><strong>{{ .Token }}</strong></p>
<p>Se non hai fatto tu la richiesta, ignora questa email.</p>
```

## 5. Crea il sito e inserisci i valori riservati

1. Nella finestra PowerShell aperta nella cartella del progetto, esegui le due righe. Accedi con il tuo account Vercel quando si apre il browser.

```powershell
npx.cmd --yes vercel@latest login
npx.cmd --yes vercel@latest deploy --prod
```

2. Accetta la creazione, seleziona il tuo spazio personale Hobby e rispondi **No** se chiede di collegare un progetto esistente. Scegli un nome libero, per esempio `fantaf1` seguito da un nome per la lega. Usa la cartella corrente `./` e conferma le impostazioni rilevate per Next.js. Non serve un repository Git.
3. In **Vercel → progetto → Settings → Domains**, copia l’indirizzo stabile di produzione che termina con `.vercel.app`. Usa sempre questo dominio, con `https://` davanti e senza barra finale. Il primo caricamento serve per avere l’indirizzo. Gli accessi funzioneranno dopo il secondo caricamento.
4. In Supabase vai su **Authentication → URL Configuration**. Imposta **Site URL** sull’indirizzo stabile. Aggiungi lo stesso indirizzo con una barra finale in **Redirect URLs** e salva.
5. Genera il segreto per il processo automatico con questa riga e conservalo. Il comando lo copia negli appunti.

```powershell
Set-Clipboard -Value (([guid]::NewGuid().ToString("N")) + ([guid]::NewGuid().ToString("N")))
```

6. In **Vercel → progetto → Settings → Environment Variables** aggiungi le otto variabili seguenti per **Production**. Incolla i valori senza virgolette. Usa l’opzione **Sensitive** per database, chiave segreta e segreto della sincronizzazione. Non mettere segreti nei file del progetto.

| Nome | Valore |
| --- | --- |
| `CRON_SECRET` | Il segreto di 64 caratteri appena generato |
| `DATABASE_URL` | L’indirizzo completo del Transaction pooler con la password inserita |
| `DATABASE_CA` | Testo completo del certificato CA di Supabase, su più righe |
| `SUPABASE_URL` | Project URL di Supabase, senza `/rest/v1` |
| `SUPABASE_PUBLISHABLE_KEY` | Chiave che inizia con `sb_publishable_` |
| `SUPABASE_SECRET_KEY` | Chiave server che inizia con `sb_secret_` |
| `ADMIN_EMAIL` | Il tuo indirizzo email personale, al quale puoi ricevere un codice |
| `SITE_URL` | Indirizzo stabile di produzione di Vercel, identico al Site URL di Supabase |

7. Verifica nelle impostazioni del progetto che **Fluid Compute** sia attivo e che i visitatori possano raggiungere il dominio di produzione senza accesso Vercel. L’accesso alla lega è gestito dall’app. Ripubblica per applicare le variabili.

```powershell
npx.cmd --yes vercel@latest deploy --prod
```

## 6. Diventa amministratore e apri il primo GP

1. Apri il dominio stabile configurato. Scegli **Registrati**, usa l’email indicata in `ADMIN_EMAIL` e crea una password personale di almeno 10 caratteri. Lascia vuoto il codice invito. Inserisci il codice ricevuto per email senza chiudere la scheda. Se il messaggio non arriva, controlla spam e **Resend → Emails**. Per un codice scaduto, ripeti la registrazione dopo il tempo minimo di reinvio.
2. Crea la tua scuderia, scegli un colore e salva. In alto vedrai **Admin**. Da telefono lo trovi sotto **Altro**. Questa attivazione funziona una sola volta. Per rientrare usa **Accedi** o **Password dimenticata?**. Cambiare `ADMIN_EMAIL` dopo l’attivazione non trasferisce il ruolo.
3. In **Admin → Lega** imposta nome della lega, eventuale logo, anno della stagione e budget standard. A stagione finita seleziona l’anno successivo se vuoi preparare la nuova lega. Salva e premi **Sincronizza ora**. Controlla l’esito e il calendario. Tra due richieste manuali attendi almeno due minuti.
4. Premi **Attiva sincronizzazione**. Verifica su **Supabase → Integrations → Cron** che `ff-sync` sia attivo. Alla mezz’ora o all’ora successiva riapri **Admin → Lega** e premi **Aggiorna**. L’ora dell’ultimo controllo deve essere cambiata anche se hai lasciato il sito chiuso. Se cambi indirizzo o segreto, ripubblica e usa **Riconfigura sincronizzazione**.
5. In **Admin → Calendario** seleziona il primo GP futuro. Controlla gli orari italiani di gara e qualifica principale. Lascia vuota la chiusura anticipata per usare la qualifica. Se mancano dati, usa **Aggiungi GP** o completa le date a mano. Per l’importazione copia esattamente il numero di round e il valore `circuitId` del GP dal [calendario corrente di Jolpica](https://api.jolpi.ca/ergast/f1/current.json). Se la nuova stagione non è pubblicata, puoi creare il GP e aggiornare i dati mancanti prima di aprirlo. Gli orari corretti manualmente restano protetti.
6. In **Admin → Listino** verifica i piloti, le squadre e i prezzi a fasce. Se il nuovo anno è incompleto, usa **Carica griglia di riferimento**, scegli una stagione già disputata e aggiorna gli abbinamenti prima di aprire. Per i nuovi iscritti usa i rispettivi `driverId` e `constructorId` di Jolpica. Disattiva gli assenti. Verifica il minimo, premi **Anteprima impatto**, poi **Salva e apri GP** e conferma. Ripeti l’apertura per ciascun GP. A GP aperto, dopo una modifica avvisa gli amici di leggere l’avviso sul sito e riconfermare se richiesto.
7. In **Admin → Inviti e membri** crea un invito da un utilizzo, per esempio valido 48 ore. Copia subito il link e mandalo al primo amico. Il destinatario apre il link, si registra, verifica l’email e crea la scuderia. Se ha già verificato l’account, può inserire il codice nella pagina **Accedi**.
8. Schierate entrambi le dieci scelte e premete **Conferma**. Verificate le ricevute e la sezione **Consegne della lega**. Prima del blocco si vede solo chi ha consegnato. Dopo il blocco aprite **Calendario → Risultati** e confrontate le scuderie. Per un dato dubbio usa **Admin → Risultati**, scegli la voce e verifica la fonte. La correzione manuale resta protetta finché non selezioni **Ripristina sincronizzazione** e confermi. Seleziona il GP e premi **Sincronizza ora** per anticipare il controllo.

Per ricontrollare le impostazioni dei servizi consulta [Supabase Cron](https://supabase.com/docs/guides/cron), [SMTP](https://supabase.com/docs/guides/auth/auth-smtp), [Resend](https://resend.com/docs/send-with-supabase-smtp), [limiti email](https://resend.com/docs/knowledge-base/account-quotas-and-limits) e [Vercel CLI](https://vercel.com/docs/cli/deploying-from-cli).
