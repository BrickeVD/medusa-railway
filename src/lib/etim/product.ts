import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { updateProductVariantsWorkflow, updateProductsWorkflow } from "@medusajs/medusa/core-flows"
import { controleer, controleerExtra, EtimFout, geefKlasse, klasseCode, maten, naarKenmerken, uitKenmerken } from "."
import type { Extra, Klasse, Waarden } from "."

type Meta = Record<string, any>
const gelijk = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

const haal = async (c: MedusaContainer, id: string) => {
  const { data } = await c.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product",
    fields: ["id", "title", "metadata", "height", "width", "length", "weight", "categories.handle", "variants.id", "variants.title", "variants.sku", "variants.metadata", "variants.variant_rank", "variants.height", "variants.width", "variants.length", "variants.weight"],
    filters: { id },
  })
  const p = data[0] as any
  if (!p) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Dit product bestaat niet meer.")
  p.variants = (p.variants ?? []).sort((a: any, b: any) => (a.variant_rank ?? 0) - (b.variant_rank ?? 0))
  return p
}

/** Enkel artikelen van Zelfbouw krijgen het blok, de andere winkel in deze Medusa niet */
const vanZelfbouw = (p: any) =>
  !!(p.metadata?.groep || p.metadata?.etim_klasse || (p.categories ?? []).some((c: any) => c?.handle?.startsWith("zelfbouw-")))

type Stand = { klasse: Klasse | null; waarden: Waarden; extra: Extra; kleur: Record<string, { waarden: Waarden; extra: Extra | null; weg: string[] }>; bewaard: boolean }

/** De stand van een product. Is het nog niet omgezet, dan lezen we de oude tekst en bewaren we niets */
const stand = (p: any): Stand => {
  const m: Meta = p.metadata ?? {}, V: any[] = p.variants, fam = V.length > 1 || !!m.familie
  if (m.etim) {
    const klasse = geefKlasse(klasseCode(m.etim_klasse))
    return {
      klasse, waarden: m.etim, extra: m.etim_extra ?? [], bewaard: true,
      kleur: Object.fromEntries(V.map((v) => [v.id, { waarden: fam ? v.metadata?.etim ?? {} : {}, extra: fam ? v.metadata?.etim_extra ?? null : null, weg: fam ? v.metadata?.etim_weg ?? [] : [] }])),
    }
  }
  const alle: Meta[] = fam ? V.map((v) => ({ ...m, ...v.metadata })) : [m]
  const klasse = geefKlasse(alle.map((a) => klasseCode(a.etim_klasse)).find(Boolean) ?? "")
  const D = alle.map((a) => uitKenmerken(klasse, a.kenmerken))
  // Wat voor elke kleur gelijk is, staat één keer bij het product
  const waarden: Waarden = {}
  for (const [c, w] of Object.entries(D[0]?.waarden ?? {})) if (D.every((d) => gelijk(d.waarden[c], w))) waarden[c] = w
  const extra = D.length && D.every((d) => gelijk(d.extra, D[0].extra)) ? D[0].extra : []
  return {
    klasse, waarden, extra, bewaard: false,
    kleur: Object.fromEntries(V.map((v, i) => [v.id, {
      waarden: fam ? Object.fromEntries(Object.entries(D[i].waarden).filter(([c]) => !Object.hasOwn(waarden, c))) : {},
      extra: fam && !gelijk(D[i].extra, extra) ? D[i].extra : null, weg: [],
    }])),
  }
}

const vol = (s: Stand, id: string) => {
  const k = s.kleur[id], w = { ...s.waarden, ...k?.waarden }
  for (const c of k?.weg ?? []) delete w[c]
  return { waarden: w, extra: k?.extra ?? s.extra }
}

const antwoord = (p: any, s: Stand) => ({
  tonen: vanZelfbouw(p),
  bewaard: s.bewaard,
  klasse: s.klasse,
  waarden: s.waarden,
  extra: s.extra,
  varianten: p.variants.map((v: any) => ({ id: v.id, titel: v.title, sku: v.sku, waarden: s.kleur[v.id].waarden, extra: s.kleur[v.id].extra, weg: s.kleur[v.id].weg })),
})

export const geef = async (c: MedusaContainer, id: string) => {
  const p = await haal(c, id)
  return antwoord(p, stand(p))
}

export type Invoer = { klasse?: string; waarden?: Record<string, unknown>; extra?: unknown; variant_id?: string }

export const bewaar = async (c: MedusaContainer, id: string, inv: Invoer) => {
  const p = await haal(c, id), s = stand(p), m: Meta = p.metadata ?? {}
  if (!vanZelfbouw(p) && !inv.klasse) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Dit product hoort niet bij Zelfbouw.")
  try {
    if (inv.variant_id) {
      if (!Object.hasOwn(s.kleur, inv.variant_id)) throw new EtimFout("Deze variant hoort niet bij dit product.")
      if (!s.klasse) throw new EtimFout("Kies eerst een ETIM-klasse bij het product.")
      const alles = controleer(s.klasse, inv.waarden ?? {}), x = controleerExtra(inv.extra)
      // Bij de kleur bewaren we enkel wat afwijkt van het product
      s.kleur[inv.variant_id] = {
        waarden: Object.fromEntries(Object.entries(alles).filter(([q, w]) => !gelijk(s.waarden[q], w))),
        extra: gelijk(x, s.extra) ? null : x,
        weg: Object.keys(s.waarden).filter((q) => !Object.hasOwn(alles, q)),
      }
    } else if (inv.waarden || inv.klasse) {
      const code = klasseCode(inv.klasse) || s.klasse?.code || "", k = geefKlasse(code)
      if (!k) throw new EtimFout("Kies eerst een ETIM-klasse.")
      const nieuw = controleer(k, inv.waarden ?? s.waarden), hoort = new Set(k.velden.map((v) => v.code)), anders = k.code !== s.klasse?.code
      for (const q of Object.values(s.kleur)) {
        q.waarden = Object.fromEntries(Object.entries(q.waarden).filter(([f, w]) => hoort.has(f) && !gelijk(nieuw[f], w)))
        q.weg = q.weg.filter((f) => Object.hasOwn(nieuw, f))
        // Een waarde kan in de nieuwe klasse een ander soort veld zijn
        if (anders) q.waarden = Object.fromEntries(Object.entries(q.waarden).filter(([f, w]) => { try { controleer(k, { [f]: w }); return true } catch { return false } }))
      }
      s.klasse = k
      s.waarden = nieuw
      if (inv.extra !== undefined) s.extra = controleerExtra(inv.extra)
    }
  } catch (e) {
    if (e instanceof EtimFout) throw new MedusaError(MedusaError.Types.INVALID_DATA, e.message)
    throw e
  }
  if (!s.klasse) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Kies eerst een ETIM-klasse.")

  const naam = `${s.klasse.code} ${s.klasse.naam}`, fam = p.variants.length > 1 || !!m.familie
  const V = p.variants.map((v: any) => {
    const a = vol(s, v.id), k = s.kleur[v.id]
    return { id: v.id, maat: maten(s.klasse, a.waarden, a.extra), meta: { ...v.metadata, etim: k.waarden, etim_extra: k.extra, etim_weg: k.weg, etim_klasse: naam, kenmerken: naarKenmerken(s.klasse, a.waarden, a.extra) } as Meta }
  })
  // Maten die voor alle kleuren gelijk zijn, komen ook bij het product
  const M0 = V[0]?.maat ?? {}, samen = Object.fromEntries(Object.entries(M0).filter(([q, n]) => V.every((v: any) => v.maat[q] === n)))
  await updateProductsWorkflow(c).run({
    input: { selector: { id }, update: { ...samen, metadata: { ...m, etim: s.waarden, etim_extra: s.extra, etim_klasse: naam, kenmerken: naarKenmerken(s.klasse, s.waarden, s.extra) } } as any },
  })
  if (V.length)
    await updateProductVariantsWorkflow(c).run({
      input: { product_variants: V.map((v: any) => ({ id: v.id, ...v.maat, ...(fam && { metadata: v.meta }) })) },
    })
  return geef(c, id)
}

/**
 * Wie in Medusa een eigenschap bewaarde, heeft het laatste woord. Schrijft een script daarna nog oude tekst
 * in "kenmerken" of een andere klasse, dan zetten we die terug naar wat hier bewaard is.
 */
export const herstel = async (c: MedusaContainer, id: string) => {
  const p = await haal(c, id).catch(() => null)
  if (!p?.metadata?.etim) return false
  const s = stand(p), fam = p.variants.length > 1 || !!p.metadata.familie
  if (!s.klasse) return false
  const naam = `${s.klasse.code} ${s.klasse.naam}`
  const fout = (m: Meta, t: string) => m?.kenmerken !== t || m?.etim_klasse !== naam
  const scheef = fout(p.metadata, naarKenmerken(s.klasse, s.waarden, s.extra)) ||
    (fam && p.variants.some((v: any) => { const a = vol(s, v.id); return fout(v.metadata, naarKenmerken(s.klasse, a.waarden, a.extra)) }))
  if (scheef) await bewaar(c, id, {})
  return scheef
}

/** Vult hoogte, breedte, lengte en gewicht in waar Medusa ze nog niet heeft. De eigenschappen zelf blijven onaangeroerd */
export const vulMaten = async (c: MedusaContainer) => {
  const q = c.resolve(ContainerRegistrationKeys.QUERY), VELD = ["height", "width", "length", "weight"]
  let producten = 0, varianten = 0
  for (let skip = 0; ; skip += 200) {
    const { data } = await q.graph({
      entity: "product",
      fields: ["id", "metadata", ...VELD, "categories.handle", "variants.id", "variants.title", "variants.sku", "variants.metadata", "variants.variant_rank", ...VELD.map((f) => `variants.${f}`)],
      pagination: { skip, take: 200, order: { id: "ASC" } },
    })
    const P: any[] = [], V: any[] = []
    for (const p of data as any[]) {
      if (!vanZelfbouw(p)) continue
      p.variants = p.variants ?? []
      const s = stand(p), M = p.variants.map((v: any) => { const a = vol(s, v.id); return maten(s.klasse, a.waarden, a.extra) })
      const leeg = (r: any, m: Record<string, number>) => Object.fromEntries(Object.entries(m).filter(([f]) => r[f] === null || r[f] === undefined || r[f] === ""))
      p.variants.forEach((v: any, i: number) => { const m = leeg(v, M[i]); if (Object.keys(m).length) V.push({ id: v.id, ...m }) })
      const samen = Object.fromEntries(Object.entries(M[0] ?? {}).filter(([f, n]) => M.every((m: any) => m[f] === n))) as Record<string, number>, m = leeg(p, samen)
      if (Object.keys(m).length) P.push({ id: p.id, ...m })
    }
    if (P.length) await updateProductsWorkflow(c).run({ input: { products: P } })
    if (V.length) await updateProductVariantsWorkflow(c).run({ input: { product_variants: V } })
    producten += P.length; varianten += V.length
    if (data.length < 200) return { producten, varianten }
  }
}
