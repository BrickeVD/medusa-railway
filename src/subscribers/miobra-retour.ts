import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { meldMiobra, VAN_MIOBRA } from "../lib/miobra"

/** Retour ontvangen in de admin: de winkel laat de klant weten dat het pakket er is */
export default async function miobraRetour({ event, container }: SubscriberArgs<{ order_id: string; return_id: string; no_notification?: boolean }>) {
  if (event.data.no_notification) return
  const log = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  try {
    const o = (await query.graph({ entity: "order", fields: ["id", "display_id", "metadata"], filters: { id: event.data.order_id } })).data[0] as any
    if (!o || !VAN_MIOBRA.includes(o.metadata?.bron)) return
    const r = (await query.graph({ entity: "return", fields: ["id", "items.item_id", "items.quantity", "items.received_quantity"], filters: { id: event.data.return_id } })).data[0] as any
    const regels = (r?.items ?? []).map((i: any) => ({ id: i.item_id, n: Number(i.received_quantity || i.quantity) }))
    log.info(`[miobra] retour toegekomen, bestelling ${o.display_id}: ${await meldMiobra({ soort: "retour", id: o.id, merk: event.data.return_id, regels })}`)
  } catch (e) {
    log.error(`[miobra] retour melden mislukt: ${(e as Error).message}`)
  }
}

export const config: SubscriberConfig = { event: "order.return_received" }
