import { createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import { removeCustomerAccountWorkflow } from "@medusajs/core-flows"
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, generateJwtToken, Modules } from "@medusajs/framework/utils"

/**
 * Wat de winkel van Miobra met een account mag doen nadat ze zelf een code of wachtwoord heeft
 * nagekeken: inloggen met een code, een adres bevestigen of wijzigen, en een account wissen.
 * De inhoud is ondertekend met MIOBRA_HAAK en blijft twee minuten geldig. Er staat nooit een
 * sleutel of code in de logs.
 */
const POGING = 120_000

export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const { inhoud, zegel } = (req.body ?? {}) as { inhoud?: unknown; zegel?: unknown }
  const sleutel = process.env.MIOBRA_HAAK
  const nee = () => res.status(403).json({ message: "Niet toegestaan" })
  if (!sleutel || typeof inhoud !== "string" || inhoud.length > 5000) return nee()
  const goed = createHmac("sha256", sleutel).update("account:" + inhoud).digest()
  const kreeg = Buffer.from(String(zegel ?? ""), "hex")
  if (kreeg.length !== goed.length || !timingSafeEqual(kreeg, goed)) return nee()
  const b = JSON.parse(inhoud) as Record<string, any>
  if (!(Math.abs(Date.now() - Number(b.t)) < POGING)) return nee()

  const auth = req.scope.resolve(Modules.AUTH)
  const klanten = req.scope.resolve(Modules.CUSTOMER)
  const email = String(b.email ?? "").trim().toLowerCase()
  const vindIdentiteit = async (adres: string) =>
    (await auth.listAuthIdentities({ provider_identities: { entity_id: adres, provider: "emailpass" } } as any, { relations: ["provider_identities"] }))[0]
  const identiteit = email ? await vindIdentiteit(email) : undefined
  const klantId = identiteit?.app_metadata?.customer_id as string | undefined
  if (!identiteit || !klantId) return res.json({ gevonden: false })
  const klant = await klanten.retrieveCustomer(klantId).catch(() => null)
  if (!klant) return res.json({ gevonden: false })

  const bewaar = (extra: Record<string, unknown>) => klanten.updateCustomers(klant.id, { metadata: { ...klant.metadata, ...extra } })

  if (b.doel === "kijk") return res.json({ gevonden: true, id: klant.id, voornaam: klant.first_name, email_zegel: klant.metadata?.email_zegel ?? null })

  if (b.doel === "bevestig") {
    await bewaar({ email_zegel: String(b.email_zegel ?? "") })
    return res.json({ gevonden: true })
  }

  if (b.doel === "in") {
    /* Was het adres nog nooit bevestigd, dan kan iemand anders dit wachtwoord gekozen hebben. Dan geldt het niet meer */
    if (b.wachtwoord_weg) await auth.updateProvider("emailpass", { entity_id: email, password: randomBytes(32).toString("hex") })
    if (b.email_zegel) await bewaar({ email_zegel: String(b.email_zegel) })
    const { http } = req.scope.resolve(ContainerRegistrationKeys.CONFIG_MODULE).projectConfig
    const token = generateJwtToken(
      { actor_id: klant.id, actor_type: "customer", auth_identity_id: identiteit.id, auth_provider: "emailpass", app_metadata: { ...identiteit.app_metadata, customer_id: klant.id }, user_metadata: {} },
      { secret: http.jwtSecret, expiresIn: http.jwtExpiresIn as any, jwtOptions: http.jwtOptions }
    )
    return res.json({ gevonden: true, token })
  }

  if (b.doel === "adres") {
    const nieuw = String(b.nieuw ?? "").trim().toLowerCase()
    if (!/^\S+@\S+\.\S+$/.test(nieuw)) return res.json({ gevonden: true, ok: false })
    const [bezet] = await klanten.listCustomers({ email: nieuw, has_account: true } as any, { take: 1 })
    if (bezet || (await vindIdentiteit(nieuw))) return res.json({ gevonden: true, ok: false, bezet: true })
    const pi = identiteit.provider_identities!.find((p) => p.provider === "emailpass")!
    await auth.updateProviderIdentities([{ id: pi.id, entity_id: nieuw } as any])
    try {
      await klanten.updateCustomers(klant.id, { email: nieuw, metadata: { ...klant.metadata, email_zegel: String(b.email_zegel ?? "") } } as any)
    } catch (e) {
      await auth.updateProviderIdentities([{ id: pi.id, entity_id: email } as any])
      throw e
    }
    return res.json({ gevonden: true, ok: true })
  }

  if (b.doel === "wis") {
    /* Medusa zet een klant enkel op "verwijderd". Daarom halen we eerst de gegevens zelf weg. Bestellingen houden hun eigen adres, voor de boekhouding en de garantie */
    const adressen = await klanten.listCustomerAddresses({ customer_id: klant.id } as any, { select: ["id"] })
    await removeCustomerAccountWorkflow(req.scope).run({ input: { customerId: klant.id } })
    if (adressen.length) await klanten.deleteCustomerAddresses(adressen.map((a) => a.id))
    await klanten.restoreCustomers([klant.id])
    await klanten.updateCustomers(klant.id, { email: `gewist-${klant.id.toLowerCase()}@miobra.invalid`, first_name: null, last_name: null, phone: null, company_name: null, metadata: null } as any)
    await klanten.softDeleteCustomers([klant.id])
    return res.json({ gevonden: true, ok: true })
  }

  return res.status(400).json({ message: "Onbekend" })
}
