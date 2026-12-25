import { createHmac } from "node:crypto"

/**
 * Meldt iets aan de winkel van Miobra, die de mails naar klanten stuurt. De handtekening
 * bewijst dat de melding van Medusa komt. MIOBRA_HAAK is dezelfde waarde als DOSSIER_SECRET
 * bij de winkel, in Railway gekoppeld met een verwijzing.
 */
export async function meldMiobra(inhoud: Record<string, unknown>) {
  const sleutel = process.env.MIOBRA_HAAK
  const url = (process.env.MIOBRA_URL || "https://zelfbouw-elektriciteit-production.up.railway.app").replace(/\/+$/, "")
  if (!sleutel) return "MIOBRA_HAAK ontbreekt"
  const tekst = JSON.stringify(inhoud)
  const zegel = createHmac("sha256", sleutel).update("haak:" + tekst).digest("hex")
  const r = await fetch(`${url}/api/haak`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-miobra-zegel": zegel },
    body: tekst,
    signal: AbortSignal.timeout(30_000),
  })
  if (!r.ok) throw new Error(`Miobra antwoordt ${r.status}`)
  return ((await r.json()) as { ok?: boolean }).ok ? "verstuurd" : "niet verstuurd"
}

export const VAN_MIOBRA = ["webshop", "zelfbouwplanner"]
