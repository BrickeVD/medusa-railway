import { defineConfig, loadEnv } from "@medusajs/framework/utils"
import { clientOpties, opslagen } from "./src/lib/opslag"

loadEnv(process.env.NODE_ENV || "development", process.cwd())

const port = Number(process.env.PORT || 9000)

/**
 * Every URL Medusa hands to a browser — admin asset paths, uploaded file URLs,
 * CORS origins — has to be the *server* service's public URL, and the worker
 * service has no public domain of its own. So both services are given the same
 * MEDUSA_PUBLIC_URL rather than deriving it from RAILWAY_PUBLIC_DOMAIN, which is
 * only injected into the service that owns the domain.
 */
const publicUrl = (
  process.env.MEDUSA_PUBLIC_URL ||
  (process.env.RAILWAY_PUBLIC_DOMAIN
    ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`
    : `http://localhost:${port}`)
).replace(/\/+$/, "")

const storefrontUrl = (process.env.STOREFRONT_URL || "").replace(/\/+$/, "")

/** Miobra rekent af via dezelfde Medusa, naast de winkel in STOREFRONT_URL */
const miobraUrl = (process.env.MIOBRA_WINKEL || "https://miobra.be").replace(/\/+$/, "")

const origins = (...values: (string | undefined)[]) =>
  Array.from(
    new Set(
      values
        .flatMap((value) => (value || "").split(","))
        .map((value) => value.trim())
        .filter(Boolean)
    )
  ).join(",")

const redisUrl = process.env.REDIS_URL

const opslag = opslagen()[0]

// Zo zie je in de logs waar foto's heen gaan. Sleutels staan hier nooit bij.
console.log(
  opslag
    ? `[medusa-railway] foto's gaan naar ${opslag.naam}, bucket ${opslag.bucket}, ${opslag.endpoint}`
    : "[medusa-railway] geen opslag ingesteld, foto's staan enkel op de schijf"
)

/**
 * Cloudflare R2 gaat voor zodra zijn sleutels zijn ingevuld, anders de bucket
 * van Railway (zie src/lib/opslag.ts). Met R2_PUBLIC_URL komen foto's rechtstreeks
 * van je eigen fotodomein, met de cache van Cloudflare. Zonder dat adres gaat het
 * via /media, zoals hieronder beschreven.
 *
 * Uploads are served back through this app's own /media/:key route, which signs
 * a short-lived read against the bucket. Railway's managed buckets answer 403 to
 * anonymous GETs and implement no bucket policy, so a raw bucket URL would leave
 * every product image broken for logged-out shoppers.
 */
const fileProvider = opslag
  ? {
      resolve: "@medusajs/medusa/file-s3",
      id: "s3",
      options: {
        file_url: opslag.publicUrl || `${publicUrl}/media`,
        authentication_method: "access-key",
        access_key_id: opslag.accessKeyId,
        secret_access_key: opslag.secretAccessKey,
        region: opslag.region,
        bucket: opslag.bucket,
        endpoint: opslag.endpoint,
        // Railway's bucket ignores canned ACLs and R2 has none; omitting the
        // header keeps the same call working against both.
        acl: false,
        additional_client_config: clientOpties(opslag),
      },
    }
  : {
      resolve: "@medusajs/medusa/file-local",
      id: "local",
      options: {
        upload_dir: "static",
        backend_url: `${publicUrl}/static`,
      },
    }

/**
 * Betaalaanbieders verschijnen pas als hun sleutel is ingevuld. Zet ze daarna
 * aan per regio: Settings > Regions > Payment Providers. De testbetaling
 * (pp_system_default) zit altijd in Medusa.
 */
const stripeKey = process.env.STRIPE_API_KEY
const mollieKey = process.env.MOLLIE_API_KEY

const paymentProviders = [
  ...(stripeKey
    ? [
        {
          resolve: "@medusajs/medusa/payment-stripe",
          id: "stripe",
          options: {
            apiKey: stripeKey,
            webhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
            capture: true,
          },
        },
      ]
    : []),
  ...(mollieKey
    ? [
        {
          resolve: "./src/modules/mollie",
          id: "mollie",
          options: {
            apiKey: mollieKey,
            serverUrl: publicUrl,
            storefrontUrl: storefrontUrl || miobraUrl,
            extraWinkels: [miobraUrl],
            description: process.env.MOLLIE_DESCRIPTION,
            apiEndpoint: process.env.MOLLIE_API_ENDPOINT,
          },
        },
      ]
    : []),
]

module.exports = defineConfig({
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    redisUrl,
    workerMode: (process.env.MEDUSA_WORKER_MODE || "shared") as
      | "shared"
      | "worker"
      | "server",
    // `port` is not a projectConfig key — `medusa start` reads PORT from the
    // environment itself.
    http: {
      storeCors: process.env.STORE_CORS || origins(storefrontUrl, publicUrl),
      adminCors: process.env.ADMIN_CORS || origins(publicUrl),
      authCors:
        process.env.AUTH_CORS || origins(publicUrl, storefrontUrl),
      jwtSecret: process.env.JWT_SECRET,
      cookieSecret: process.env.COOKIE_SECRET,
    },
  },
  admin: {
    disable: process.env.DISABLE_MEDUSA_ADMIN === "true",
  },
  modules: [
    {
      resolve: "@medusajs/medusa/file",
      options: { providers: [fileProvider] },
    },
    ...(paymentProviders.length
      ? [
          {
            resolve: "@medusajs/medusa/payment",
            options: { providers: paymentProviders },
          },
        ]
      : []),
    ...(redisUrl
      ? [
          {
            resolve: "@medusajs/medusa/caching",
            options: {
              providers: [
                {
                  resolve: "@medusajs/medusa/caching-redis",
                  id: "caching-redis",
                  is_default: true,
                  options: { redisUrl },
                },
              ],
            },
          },
          {
            resolve: "@medusajs/medusa/event-bus-redis",
            options: { redisUrl },
          },
          {
            resolve: "@medusajs/medusa/workflow-engine-redis",
            options: { redis: { redisUrl } },
          },
          {
            resolve: "@medusajs/medusa/locking",
            options: {
              providers: [
                {
                  resolve: "@medusajs/medusa/locking-redis",
                  id: "locking-redis",
                  is_default: true,
                  options: { redisUrl },
                },
              ],
            },
          },
        ]
      : []),
  ],
})
