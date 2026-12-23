/**
 * Waar foto's staan. De eerste in de lijst krijgt de nieuwe foto's; de andere
 * blijven leesbaar via /media, zodat oude foto's werken na een overstap.
 */
export type Opslag = {
  naam: "r2" | "s3"
  bucket: string
  endpoint?: string
  region: string
  accessKeyId: string
  secretAccessKey: string
  publicUrl: string
  forcePathStyle: boolean
}

const env = (naam: string) => (process.env[naam] || "").trim()

export const opslagen = (): Opslag[] => {
  const lijst: Opslag[] = []
  const account = env("R2_ACCOUNT_ID")

  if (
    account &&
    env("R2_BUCKET") &&
    env("R2_ACCESS_KEY_ID") &&
    env("R2_SECRET_ACCESS_KEY")
  ) {
    const url = env("R2_PUBLIC_URL").replace(/\/+$/, "")
    lijst.push({
      naam: "r2",
      bucket: env("R2_BUCKET"),
      // Een bucket met EU-jurisdictie heeft een eigen adres: zet dan R2_ENDPOINT.
      endpoint:
        env("R2_ENDPOINT").replace(/\/+$/, "") ||
        `https://${account}.r2.cloudflarestorage.com`,
      region: "auto",
      accessKeyId: env("R2_ACCESS_KEY_ID"),
      secretAccessKey: env("R2_SECRET_ACCESS_KEY"),
      publicUrl: url && !/^https?:/.test(url) ? `https://${url}` : url,
      forcePathStyle: true,
    })
  }

  if (env("S3_BUCKET") && env("S3_ACCESS_KEY_ID") && env("S3_SECRET_ACCESS_KEY")) {
    lijst.push({
      naam: "s3",
      bucket: env("S3_BUCKET"),
      endpoint: env("S3_ENDPOINT") || undefined,
      region: env("S3_REGION") || "auto",
      accessKeyId: env("S3_ACCESS_KEY_ID"),
      secretAccessKey: env("S3_SECRET_ACCESS_KEY"),
      publicUrl: "",
      forcePathStyle: env("S3_FORCE_PATH_STYLE") === "true",
    })
  }

  return lijst
}

/** R2 kent niet elke controlesom die de AWS-SDK uit zichzelf meestuurt. */
export const clientOpties = (o: Opslag) => ({
  forcePathStyle: o.forcePathStyle,
  ...(o.naam === "r2"
    ? {
        requestChecksumCalculation: "WHEN_REQUIRED" as const,
        responseChecksumValidation: "WHEN_REQUIRED" as const,
      }
    : {}),
})
