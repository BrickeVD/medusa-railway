import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { meldMiobra } from "../lib/miobra"

/** Klant van Miobra is zijn wachtwoord vergeten: de winkel stuurt de link. De sleutel komt nooit in de logs */
export default async function miobraWachtwoord({ event, container }: SubscriberArgs<{ entity_id: string; token: string; actor_type: string; metadata?: Record<string, unknown> }>) {
  const { entity_id, token, actor_type, metadata } = event.data
  if (actor_type !== "customer" || metadata?.winkel !== "miobra") return
  const log = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    log.info(`[miobra] mail voor nieuw wachtwoord: ${await meldMiobra({ soort: "wachtwoord", email: entity_id, token })}`)
  } catch (e) {
    log.error(`[miobra] mail voor nieuw wachtwoord mislukt: ${(e as Error).message}`)
  }
}

export const config: SubscriberConfig = { event: "auth.password_reset" }
