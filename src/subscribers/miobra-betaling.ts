import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules, PaymentActions, PaymentWebhookEvents } from "@medusajs/framework/utils"
import { meldMiobra, VAN_MIOBRA } from "../lib/miobra"

/**
 * Betaling mislukt of verlopen bij Mollie: er is dan nog geen bestelling, enkel een mandje.
 * Breekt de klant zelf af, dan mailen we niet. Is het mandje intussen toch betaald, ook niet.
 */
export default async function miobraBetaling({ event, container }: SubscriberArgs<any>) {
  if (!/mollie/.test(String(event.data?.provider ?? ""))) return
  const log = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const haal = async (entity: string, fields: string[], filters: Record<string, unknown>) => ((await query.graph({ entity, fields, filters } as any)).data as any[])[0]
  try {
    const d = { ...event.data, payload: { ...event.data.payload } }
    if (d.payload.rawData?.type === "Buffer") d.payload.rawData = Buffer.from(d.payload.rawData.data)
    const stand = await container.resolve(Modules.PAYMENT).getWebhookActionAndData(d)
    const sessie = stand.data?.session_id
    if (stand.action !== PaymentActions.FAILED || !sessie) return
    const s = await haal("payment_session", ["id", "payment_collection_id"], { id: sessie })
    const cartId = s && (await haal("cart_payment_collection", ["cart_id"], { payment_collection_id: s.payment_collection_id }))?.cart_id
    const c = cartId && (await haal("cart", ["id", "completed_at", "metadata"], { id: cartId }))
    if (!c || c.completed_at || !VAN_MIOBRA.includes(c.metadata?.bron)) return
    log.info(`[miobra] betaling mislukt: ${await meldMiobra({ soort: "betaling", mandje: c.id, merk: sessie })}`)
  } catch (e) {
    log.error(`[miobra] mislukte betaling melden mislukt: ${(e as Error).message}`)
  }
}

export const config: SubscriberConfig = { event: PaymentWebhookEvents.WebhookReceived }
