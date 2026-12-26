# medusa-railway

[Medusa](https://medusajs.com) 2.x packaged for [Railway](https://railway.com) as
two services from one image: a **server** (Store and Admin APIs plus the Admin
dashboard at `/app`) and a **worker** (scheduled jobs, subscribers and long-running
workflows), which is the split Medusa's own deployment guide prescribes.

Medusa ships no runnable backend image — `create-medusa-app` scaffolds a project
you build yourself — so this repository *is* the image.

## What is in here

| Path | Purpose |
|---|---|
| `medusa-config.ts` | Redis caching / event bus / workflow engine / locking, S3 file storage, CORS and worker mode, all driven by environment variables |
| `src/api/media/[key]/route.ts` | Public read surface for uploads: signs a short-lived bucket read and redirects |
| `src/migration-scripts/initial-data-seed.ts` | Upstream's starter seed (store, region, sales channel, publishable key, warehouse, shipping options, demo products), run by `medusa db:migrate` |
| `src/lib/etim/` | ETIM 10.0 class model (ETIM International, ODC-BY) and the logic behind the "Eigenschappen" block on product and variant pages. `metadata.etim` is the source, `metadata.kenmerken` the derived text the shop reads |
| `src/subscribers/etim-bewaken.ts` | Puts `kenmerken` back when a script overwrites properties saved in the admin |
| `src/jobs/etim-maten.ts` | Nightly: fills empty height, width, length and weight from the properties |
| `docker-entrypoint.sh` | Migrates on the server, waits for the schema on the worker, bootstraps the first admin |
| `bin/wait-for-schema.js` | The worker's wait — Railway has no service ordering and Medusa's migrations take no advisory lock |

## Environment variables

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `REDIS_URL` | yes | Enables the Redis caching, event bus, workflow engine and locking modules; without it Medusa falls back to in-memory equivalents that are single-process only |
| `JWT_SECRET`, `COOKIE_SECRET` | yes | Must be identical on the server and the worker, and stable across deploys |
| `MEDUSA_WORKER_MODE` | yes | `server` on the web service, `worker` on the background service |
| `DISABLE_MEDUSA_ADMIN` | yes | `false` on the server, `true` on the worker |
| `MEDUSA_PUBLIC_URL` | yes | The server's public URL. Set it on **both** services: the worker has no public domain, so it cannot derive one |
| `PORT` | yes | Listen port, 9000 by convention |
| `MEDUSA_ADMIN_EMAIL`, `MEDUSA_ADMIN_PASSWORD` | first boot | The first admin user. Created once; changing them later does not rewrite the account |
| `S3_BUCKET`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | recommended | Object storage for uploads. Without them Medusa writes to the container filesystem, which does not survive a deploy |
| `S3_REGION`, `S3_FORCE_PATH_STYLE` | no | Default to `auto` and virtual-host addressing |
| `STOREFRONT_URL` | with Mollie | Added to `STORE_CORS` and `AUTH_CORS`; Mollie only returns customers to this address |
| `STRIPE_API_KEY` | no | Turns on Stripe (secret key) |
| `STRIPE_WEBHOOK_SECRET` | with Stripe | Signing secret of the Stripe webhook |
| `MOLLIE_API_KEY` | no | Turns on Mollie (`test_...` or `live_...`) |
| `MOLLIE_DESCRIPTION` | no | Text on the customer's bank statement |
| `STORE_CORS`, `ADMIN_CORS`, `AUTH_CORS` | no | Override the derived origin lists outright |

## Foto's op Cloudflare R2

Zet deze variabelen op **medusa-server én medusa-worker**. Zodra de eerste vier er
staan, gaan nieuwe foto's naar R2. Foto's die al in de Railway-bucket staan blijven
werken: laat de `S3_*`-variabelen dus staan.

| Variabele | Waarde |
| --- | --- |
| `R2_ACCOUNT_ID` | Account ID van Cloudflare |
| `R2_BUCKET` | Naam van de bucket |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | R2-token met Object Read & Write op die ene bucket |
| `R2_PUBLIC_URL` | Optioneel, het domein dat je aan de bucket koppelt, bv. `https://foto.jouwdomein.be`. Leeg: foto's lopen via `/media` |
| `R2_ENDPOINT` | Alleen voor een bucket met EU-jurisdictie: `https://<account>.eu.r2.cloudflarestorage.com` |

De R2-sleutels mogen ook onder de `S3_*`-namen staan (`S3_ENDPOINT` eindigt dan op
`.r2.cloudflarestorage.com`). Medusa herkent dat zelf.

## Why uploads are served through `/media`

Medusa stores an absolute URL on every uploaded file, and shoppers fetch product
images with a plain `<img>` — no credentials. Railway's managed buckets answer
`403` to anonymous GETs and reject `PutBucketPolicy`, so a raw bucket URL leaves
every image broken. The S3 provider's `file_url` therefore points at this app's
own `/media` route, which signs a short-lived read and redirects, keeping the
bytes flowing from storage rather than through Node.

## Credits

`src/migration-scripts/initial-data-seed.ts` is taken unmodified from
[`medusajs/dtc-starter`](https://github.com/medusajs/dtc-starter) (MIT).

## Betalen met Stripe en Mollie

Een aanbieder verschijnt pas als zijn sleutel is ingevuld. Zet de variabelen op **beide** services (`medusa-server` en `medusa-worker`), want de worker verwerkt de meldingen. Zet de aanbieder daarna aan bij Settings > Regions > Payment Providers.

- **Mollie** (`src/modules/mollie`): meldingen gaan automatisch naar `/hooks/payment/mollie_mollie`, in Mollie hoef je niets in te stellen. Terugbetalen kan vanuit de Medusa-admin.
- **Stripe**: maak zelf een webhook naar `/hooks/payment/stripe_stripe` met de events `payment_intent.succeeded`, `payment_intent.payment_failed`, `payment_intent.amount_capturable_updated` en `payment_intent.partially_funded`. Gebruik je de aparte aanbieder Stripe Bancontact, dan is het adres `/hooks/payment/stripe-bancontact_stripe`.

## Miobra

- `src/subscribers/miobra-bestelling.ts` en `miobra-wachtwoord.ts` melden een nieuwe bestelling of een vergeten wachtwoord aan de winkel van Miobra (`/api/haak`). Die stuurt de mail. Andere winkels merken daar niets van.
- `src/subscribers/miobra-stand.ts` meldt verzonden, geleverd (pas als alles er is), geannuleerd en terugbetaald. Zet in de admin "Send notification" uit om geen mail te sturen bij een verzending of levering. Vul de volglink in bij het verzenden, dan staat ze in de mail.
- `POST /store/miobra/herroeping` noteert een herroeping bij de bestelling (Metadata, `herroeping`). Annuleren en terugbetalen doe je zelf in de admin.
- Variabelen op server en worker: `MIOBRA_HAAK` (verwijzing naar `DOSSIER_SECRET` van de winkel) en optioneel `MIOBRA_URL`.
- `MIOBRA_WINKEL` (standaard `https://miobra.be`): Mollie mag klanten ook naar dit adres terugsturen, naast `STOREFRONT_URL`.
