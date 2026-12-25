import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { meldMiobra, VAN_MIOBRA } from "../lib/miobra"

/** Bestelling bij Miobra: de winkel stuurt de bevestiging. Bestellingen van andere winkels slaan we over */
export default async function miobraBestelling({ event, container }: SubscriberArgs<{ id: string }>) {
  const log = container.resolve(ContainerRegistrationKeys.LOGGER)
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "order", fields: ["id", "display_id", "metadata"], filters: { id: event.data.id } })
  const o = data[0] as any
  if (!o || !VAN_MIOBRA.includes(o.metadata?.bron)) return
  try {
    log.info(`[miobra] bevestiging van bestelling ${o.display_id}: ${await meldMiobra({ soort: "bestelling", id: o.id })}`)
  } catch (e) {
    log.error(`[miobra] bevestiging van bestelling ${o.display_id} mislukt: ${(e as Error).message}`)
  }
}

export const config: SubscriberConfig = { event: "order.placed" }
