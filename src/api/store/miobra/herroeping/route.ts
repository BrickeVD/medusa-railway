import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { VAN_MIOBRA } from "../../../../lib/miobra"

/**
 * Noteert een herroeping bij de bestelling, zodat je ze in de admin ziet onder Metadata.
 * Enkel als nummer en e-mailadres samen kloppen. Er wordt niets geannuleerd of terugbetaald.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const b = (req.body ?? {}) as Record<string, unknown>
  const v = (k: string, n: number) => String(b[k] ?? "").trim().slice(0, n)
  const nr = Number(v("nr", 20)), email = v("email", 200).toLowerCase()
  if (!Number.isInteger(nr) || nr < 1 || nr > 2_000_000_000 || !email) return res.json({ gevonden: false })

  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["id", "email", "metadata"], filters: { display_id: nr } as any })
  const o = (data as any[]).find((x) => String(x.email ?? "").toLowerCase() === email && VAN_MIOBRA.includes(x.metadata?.bron))
  if (!o) return res.json({ gevonden: false })

  const oud = String(o.metadata?.herroeping ?? "")
  const regel = `${new Date().toISOString()} ${v("naam", 120)}: ${v("wat", 12_000) || "alles"}`
  await req.scope.resolve(Modules.ORDER).updateOrders(o.id, { metadata: { ...o.metadata, herroeping: [oud, regel].filter(Boolean).join("\n").slice(-30_000) } })
  res.json({ gevonden: true })
}
