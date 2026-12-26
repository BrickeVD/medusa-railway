import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { meldMiobra, VAN_MIOBRA } from "../../../../../../lib/miobra"

/** Vanuit de bestelling in de admin: laat de klant weten dat ze later komt. De winkel stuurt de mail */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const b = (req.body ?? {}) as { reden?: unknown; datum?: unknown; regels?: unknown }
  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["id", "status", "metadata"], filters: { id: req.params.id } })
  const o = data[0] as any
  if (!o || !VAN_MIOBRA.includes(o.metadata?.bron)) return res.status(404).json({ message: "Dit is geen bestelling van Miobra" })
  if (o.status === "canceled") return res.status(400).json({ message: "Deze bestelling is geannuleerd" })
  const reden = String(b.reden ?? "").replace(/\s+/g, " ").trim().slice(0, 200)
  const datum = /^\d{4}-\d{2}-\d{2}$/.test(String(b.datum ?? "")) ? String(b.datum) : ""
  const regels = Array.isArray(b.regels) ? b.regels.filter((x) => typeof x === "string").slice(0, 200) : []
  const nu = new Date().toISOString()
  let stand: string
  try {
    stand = await meldMiobra({ soort: "vertraging", id: o.id, reden, datum, regels, merk: nu })
  } catch (e) {
    return res.status(502).json({ message: `De mail is niet vertrokken: ${(e as Error).message}` })
  }
  if (stand !== "verstuurd") return res.status(502).json({ message: "De mail is niet vertrokken. Staat RESEND_API_KEY bij de winkel?" })
  const regel = `${nu.slice(0, 16).replace("T", " ")} ${datum || "datum onbekend"}${reden ? `: ${reden}` : ""}`
  await req.scope.resolve(Modules.ORDER).updateOrders(o.id, { metadata: { ...o.metadata, vertraging: [o.metadata?.vertraging, regel].filter(Boolean).join("\n").slice(-5000) } })
  res.json({ ok: true, regel })
}
