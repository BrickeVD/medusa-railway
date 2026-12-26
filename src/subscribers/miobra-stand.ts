import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { meldMiobra, VAN_MIOBRA } from "../lib/miobra"

/**
 * Verzonden, geleverd, geannuleerd of terugbetaald: de winkel van Miobra stuurt de mail.
 * Bestellingen van andere winkels slaan we over. "Geleverd" vertrekt pas als alles er is.
 */
export default async function miobraStand({ event, container }: SubscriberArgs<{ id: string; no_notification?: boolean }>) {
  if (event.data.no_notification) return
  const log = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const haal = async (entity: string, fields: string[], filters: Record<string, unknown>) =>
    ((await query.graph({ entity, fields, filters } as any)).data as any[])[0]
  const som = (rijen: any[] | undefined, veld: string) => (rijen ?? []).reduce((n, r) => n + Number(r?.[veld] ?? 0), 0)
  try {
    let orderId: string | undefined
    let inhoud: Record<string, unknown> = {}
    if (event.name === "order.canceled") {
      orderId = event.data.id
    } else if (event.name === "payment.refunded") {
      const p = await haal("payment", ["id", "payment_collection_id", "refunds.id", "refunds.amount", "refunds.created_at"], { id: event.data.id })
      const r = [...(p?.refunds ?? [])].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))[0]
      if (!r) return
      orderId = (await haal("order_payment_collection", ["order_id"], { payment_collection_id: p.payment_collection_id }))?.order_id
      inhoud = { soort: "terugbetaald", bedrag: Number(r.amount), merk: r.id }
    } else {
      const f = await haal("fulfillment", ["id", "items.quantity", "items.line_item_id", "labels.tracking_number", "labels.tracking_url"], { id: event.data.id })
      orderId = (await haal("order_fulfillment", ["order_id"], { fulfillment_id: event.data.id }))?.order_id
      const track = (f?.labels ?? []).map((l: any) => l.tracking_url).find((u: unknown) => typeof u === "string" && u.startsWith("https://"))
      inhoud = { merk: event.data.id, track, regels: (f?.items ?? []).map((i: any) => ({ id: i.line_item_id, n: Number(i.quantity) })) }
    }
    if (!orderId) return
    const o = await haal("order", ["id", "display_id", "metadata", "items.detail.quantity", "items.detail.shipped_quantity", "items.detail.delivered_quantity", "payment_collections.payments.captures.amount"], { id: orderId })
    if (!o || !VAN_MIOBRA.includes(o.metadata?.bron)) return
    const alles = (veld: string) => (o.items ?? []).every((i: any) => Number(i.detail?.[veld] ?? 0) >= Number(i.detail?.quantity ?? Infinity))
    if (event.name === "order.canceled") {
      const betaald = (o.payment_collections ?? []).some((c: any) => (c.payments ?? []).some((p: any) => som(p.captures, "amount") > 0))
      inhoud = { soort: "geannuleerd", betaald }
    }
    if (event.name === "shipment.created") inhoud = { ...inhoud, soort: "verzonden", rest: !alles("shipped_quantity") }
    if (event.name === "delivery.created") {
      if (!alles("delivered_quantity")) return
      inhoud = { soort: "geleverd" }
    }
    log.info(`[miobra] ${inhoud.soort}, bestelling ${o.display_id}: ${await meldMiobra({ ...inhoud, id: o.id })}`)
  } catch (e) {
    log.error(`[miobra] ${event.name} melden mislukt: ${(e as Error).message}`)
  }
}

export const config: SubscriberConfig = { event: ["shipment.created", "delivery.created", "order.canceled", "payment.refunded"] }
