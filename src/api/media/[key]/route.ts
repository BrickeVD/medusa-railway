import { GetObjectCommand, HeadObjectCommand, S3Client } from "@aws-sdk/client-s3"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { clientOpties, opslagen, type Opslag } from "../../../lib/opslag"

/**
 * Public read surface for uploaded files.
 *
 * Medusa stores an absolute `url` on every uploaded file and product image, and
 * shoppers fetch those with a plain <img> — no credentials. Railway's managed
 * buckets answer 403 to anonymous GETs and reject PutBucketPolicy, so the bucket
 * itself can never serve them. This route signs a short-lived read and redirects,
 * which keeps the bytes coming from storage rather than through Node.
 *
 * `medusa-config.ts` points the S3 provider's `file_url` at this path, so the
 * key is the last segment of the stored URL.
 */

const REDIRECT_MAX_AGE = 300
const SIGNED_URL_TTL = 3600

const clients = new Map<string, S3Client>()

const clientVan = (o: Opslag): S3Client => {
  let client = clients.get(o.naam)
  if (!client) {
    client = new S3Client({
      credentials: {
        accessKeyId: o.accessKeyId,
        secretAccessKey: o.secretAccessKey,
      },
      region: o.region,
      endpoint: o.endpoint,
      ...clientOpties(o),
    })
    clients.set(o.naam, client)
  }
  return client
}

/** Met twee opslagplaatsen: neem de eerste waar het bestand echt staat. */
const zoek = async (lijst: Opslag[], key: string): Promise<Opslag> => {
  for (const o of lijst.slice(0, -1)) {
    try {
      await clientVan(o).send(new HeadObjectCommand({ Bucket: o.bucket, Key: key }))
      return o
    } catch {
      // Niet hier (of even onbereikbaar): probeer de volgende.
    }
  }
  return lijst[lijst.length - 1]
}

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const lijst = opslagen()

  if (!lijst.length) {
    res.status(404).json({ message: "Object storage is not configured" })
    return
  }

  const key = String(req.params.key || "")

  if (!key || key.includes("..")) {
    res.status(400).json({ message: "Invalid key" })
    return
  }

  try {
    const o = await zoek(lijst, key)
    const url = await getSignedUrl(
      clientVan(o),
      new GetObjectCommand({ Bucket: o.bucket, Key: key }),
      { expiresIn: SIGNED_URL_TTL }
    )

    res.setHeader("Cache-Control", `public, max-age=${REDIRECT_MAX_AGE}`)
    res.redirect(302, url)
  } catch (error) {
    req.scope
      .resolve("logger")
      .error(`Failed to sign a read for media key "${key}": ${error}`)
    res.status(404).json({ message: "Not found" })
  }
}
