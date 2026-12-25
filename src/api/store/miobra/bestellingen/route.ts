import { createHmac, timingSafeEqual } from "node:crypto"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { VAN_MIOBRA } from "../../../../lib/miobra"

/**
 * Recente bestellingen van één e-mailadres, voor wie zonder account wil herroepen.
 * Alleen de winkel van Miobra mag dit vragen: het zegel is gemaakt met MIOBRA_HAAK en
 * blijft twee minuten geldig. De winkel toont de lijst pas na een code per mail.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const b = (req.body ?? {}) as Record<string, unknown>
  const sleutel = process.env.MIOBRA_HAAK
  const email = String(b.email ?? "").trim().toLowerCase().slice(0, 200), t = Number(b.t)
  const goed = createHmac("sha256", sleutel || "x").update(`bestellingen:${t}:${email}`).digest()
  const kreeg = Buffer.from(String(b.zegel ?? ""), "hex")
  if (!sleutel || !email || !(Math.abs(Date.now() - t) < 120_000) || kreeg.length !== goed.length || !timingSafeEqual(kreeg, goed)) return res.status(403).json({ message: "Niet toegestaan" })

  const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "order",
    fields: ["id", "display_id", "email", "status", "created_at", "metadata", "shipping_address.first_name", "shipping_address.last_name", "items.*"],
    filters: { email: { $ilike: email.replace(/[\\%_]/g, "\\$&") }, created_at: { $gte: new Date(Date.now() - 90 * 86_400_000) } } as any,
    pagination: { take: 50, order: { created_at: "DESC" } },
  })
  const L = (data as any[]).filter((o) => String(o.email ?? "").toLowerCase() === email && o.status !== "canceled" && VAN_MIOBRA.includes(o.metadata?.bron))
  res.json({
    bestellingen: L.map((o) => ({
      display_id: o.display_id, created_at: o.created_at, metadata: { herroeping: o.metadata?.herroeping ?? null },
      shipping_address: { first_name: o.shipping_address?.first_name ?? "", last_name: o.shipping_address?.last_name ?? "" },
      items: (o.items ?? []).map((i: any) => ({ product_title: i.product_title, variant_title: i.variant_title, variant_sku: i.variant_sku, quantity: Number(i.quantity ?? i.detail?.quantity ?? 1) })),
    })),
  })
}
