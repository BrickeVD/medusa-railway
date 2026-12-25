import model from "./model.json"

/**
 * ETIM-model (ETIM International, Open Data Commons Attribution License,
 * www.etim-international.com), compact gemaakt voor de productpagina.
 *
 * Bij een product staat in metadata:
 *   etim_klasse  "EC000042 Installatieautomaat/..."
 *   etim         { EF000227: 20, EF000889: "EV000075", EF000416: [50, 60], EF005997: false }
 *   etim_extra   [["Reeks", "Living Now"], ...]   wat niet in de klasse past
 *   kenmerken    dezelfde gegevens als tekst, afgeleid bij het bewaren. De winkel leest die.
 * Heeft een product kleuren, dan staat bij de variant enkel wat afwijkt.
 */
export type Soort = "A" | "L" | "N" | "R"
export type Waarde = string | number | boolean | [number, number]
export type Waarden = Record<string, Waarde>
export type Extra = [string, string][]
export type Veld = {
  code: string
  naam: string
  etimNaam: string
  soort: Soort
  eenheid: string
  keuzes: { code: string; naam: string }[]
}
export type Klasse = { code: string; naam: string; velden: Veld[] }

type Model = {
  klassen: Record<string, [string, [string, Soort, string, string[]][]]>
  namen: Record<string, string[]>
  alias: Record<string, string[]>
  /** Hoe vaak een klasse in de winkel voorkomt: die tonen we eerst */
  gebruik: Record<string, number>
  /** Andere namen van een klasse volgens ETIM */
  zoek: Record<string, string[]>
  waarden: Record<string, string>
}
const M = model as unknown as Model

const kaal = (t: unknown) =>
  String(t ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()

export const klasseCode = (t: unknown) => String(t ?? "").match(/EC\d{6}/)?.[0] ?? ""

export const geefKlasse = (code: string): Klasse | null => {
  const k = Object.hasOwn(M.klassen, code) ? M.klassen[code] : null
  if (!k) return null
  return {
    code,
    naam: k[0],
    velden: k[1].map(([c, soort, eenheid, keuzes]) => {
      const [etimNaam, eigen] = M.namen[c]
      return {
        code: c,
        naam: eigen || etimNaam,
        etimNaam,
        soort,
        eenheid,
        keuzes: keuzes.map((v) => ({ code: v, naam: M.waarden[v] })),
      }
    }),
  }
}

/** Woorden die mensen gebruiken en die ook niet bij de andere namen van ETIM staan */
const GEWOON: [RegExp, string][] = [
  [/^(zekering\w*|automaten)$/, "automaat"],
  [/^differentieel\w*$/, "aardlek"],
  [/^preflex$/, "installatiebuis"],
  [/^(afdekramen|afdekplaten)$/, "afdek"],
  [/^spots$/, "spot"],
  [/^(\w{4,}lamp)en$/, "$1"],
]
const ZOEK = Object.entries(M.klassen).map(([code, [naam]]) => ({ code, naam, n: kaal(naam), t: kaal(`${code} ${naam} ${(M.zoek[code] ?? []).join(" ")}`) }))

export const zoekKlassen = (q: string, max = 30) => {
  const w = kaal(q).split(" ").filter(Boolean).map((x) => { const g = GEWOON.find(([r]) => r.test(x)); return g ? x.replace(g[0], g[1]) : x })
  const punt = (k: (typeof ZOEK)[number]) =>
    Math.log1p(M.gebruik[k.code] ?? 0) * 12 +
    (w.every((x) => k.n.includes(x)) ? 30 : 0) +
    ([k.naam, ...(M.zoek[k.code] ?? [])].some((n) => kaal(n).startsWith(w.join(" "))) ? 30 : 0) +
    (k.n === w.join(" ") ? 60 : 0) +
    ([k.naam, ...(M.zoek[k.code] ?? [])].some((n) => kaal(n) === w.join(" ")) ? 40 : 0)
  return ZOEK.filter((k) => w.every((x) => k.t.includes(x)))
    .sort((a, b) => punt(b) - punt(a) || a.naam.length - b.naam.length || a.naam.localeCompare(b.naam))
    .slice(0, max)
    .map(({ code, naam }) => ({ code, naam }))
}

const getal = (t: string) => {
  const s = t.trim().replace(/^\+/, "").replace(",", ".")
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null
}
const toon = (n: number) => String(n).replace(".", ",")

/** Een waarde als leesbare tekst, zoals de klant ze ziet */
export const alsTekst = (v: Veld, w: Waarde): string => {
  const e = v.eenheid ? ` ${v.eenheid}` : ""
  if (typeof w === "boolean") return w ? "ja" : "nee"
  if (Array.isArray(w)) return w[0] === w[1] ? `${toon(w[0])}${e}` : `${toon(w[0])} tot ${toon(w[1])}${e}`
  if (typeof w === "number") return `${toon(w)}${e}`
  return v.keuzes.find((k) => k.code === w)?.naam ?? w
}

export class EtimFout extends Error {}

/** Controleert wat binnenkomt. null of leeg betekent: niet ingevuld */
export const controleer = (k: Klasse, inv: Record<string, unknown>): Waarden => {
  const uit: Waarden = {}
  for (const v of k.velden) {
    const w = Object.hasOwn(inv, v.code) ? inv[v.code] : null
    if (w === null || w === undefined || w === "") continue
    const goed =
      v.soort === "A"
        ? typeof w === "string" && v.keuzes.some((q) => q.code === w)
        : v.soort === "L"
          ? typeof w === "boolean"
          : v.soort === "N"
            ? typeof w === "number" && Number.isFinite(w)
            : Array.isArray(w) && w.length === 2 && w.every((x) => typeof x === "number" && Number.isFinite(x)) && w[0] <= w[1]
    if (!goed) throw new EtimFout(`"${v.naam}" heeft geen geldige waarde.`)
    uit[v.code] = w as Waarde
  }
  return uit
}

export const controleerExtra = (inv: unknown): Extra => {
  if (!Array.isArray(inv)) return []
  return inv.flatMap((r) => {
    const n = String(r?.[0] ?? "").replace(/[\s:]+/g, " ").trim()
    const w = String(r?.[1] ?? "").replace(/\s+/g, " ").trim()
    if (!n && !w) return []
    if (!n || !w) throw new EtimFout("Vul bij elke extra eigenschap een naam en een waarde in.")
    return [[n, w] as [string, string]]
  })
}

/** De tekst die de winkel leest: "EF000227 Nominale stroom: 20 A" per regel */
export const naarKenmerken = (k: Klasse | null, w: Waarden, x: Extra) =>
  [
    ...(k?.velden ?? [])
      .filter((v) => Object.hasOwn(w, v.code))
      // Een dubbelpunt in de naam zou de regel breken
      .map((v) => `${v.code} ${v.naam.replace(/:/g, "")}: ${alsTekst(v, w[v.code])}`),
    ...x.map(([n, t]) => `${n}: ${t}`),
  ].join("\n")

const FACTOR: Record<string, [string, number]> = {
  V: ["V", 1], kV: ["V", 1000], mV: ["V", 0.001],
  A: ["A", 1], mA: ["A", 0.001], kA: ["A", 1000],
  W: ["W", 1], kW: ["W", 1000],
  mm: ["mm", 1], cm: ["mm", 10], m: ["mm", 1000],
  g: ["g", 1], gr: ["g", 1], kg: ["g", 1000],
}
const naarEenheid = (n: number, van: string, naar: string) => {
  if (!van || van === naar) return n
  const a = FACTOR[van], b = FACTOR[naar]
  return a && b && a[0] === b[0] ? Number(((n * a[1]) / b[1]).toPrecision(12)) : null
}

/** Leest één oude tekstwaarde. Bij twijfel null: dan blijft de regel bij de extra eigenschappen */
export const lees = (v: Veld, t: string): Waarde | null => {
  const s = t.trim()
  if (v.soort === "L") return /^ja$/i.test(s) ? true : /^nee$/i.test(s) ? false : null
  if (v.soort === "A") return v.keuzes.find((k) => kaal(k.naam) === kaal(s))?.code ?? null
  const m = s.match(/^([+-]?\d+(?:[.,]\d+)?)(?:\s*(?:tot|-|–|…|\.\.\.?)\s*([+-]?\d+(?:[.,]\d+)?))?\s*([^\d\s].*)?$/)
  if (!m) return null
  const van = (m[3] ?? "").trim()
  const a = getal(m[1]), b = m[2] === undefined ? null : getal(m[2])
  if (a === null || (m[2] !== undefined && b === null)) return null
  if (van && !v.eenheid) return null
  const x = naarEenheid(a, van, v.eenheid), y = b === null ? null : naarEenheid(b, van, v.eenheid)
  if (x === null || (b !== null && y === null)) return null
  if (v.soort === "N") return b === null ? x : null
  return y === null ? [x, x] : x <= y ? [x, y] : null
}

/** Zet de oude tekst om naar ETIM. Niets gaat verloren: wat niet zeker past, komt bij extra */
export const uitKenmerken = (k: Klasse | null, tekst: unknown) => {
  const waarden: Waarden = {}, extra: Extra = [], L = String(tekst ?? "").split("\n").filter(Boolean)
  const R = L.map((l) => l.match(/^(?:(EF\d{6}) )?([^:]+): (.+)$/)).filter(Boolean) as RegExpMatchArray[]
  const opNaam = new Map<string, Veld>(), dubbel = new Set<string>()
  for (const v of k?.velden ?? [])
    for (const n of new Set([v.naam, v.etimNaam, ...(M.alias[v.code] ?? [])].map(kaal))) {
      if (opNaam.has(n)) dubbel.add(n)
      opNaam.set(n, v)
    }
  dubbel.forEach((n) => opNaam.delete(n))
  // Regels met een ETIM-code gaan voor op regels waar we op naam zoeken
  const rest: [string, string][] = []
  for (const [, c, n, t] of R) {
    const v = c && k?.velden.find((q) => q.code === c), w = v ? lees(v, t) : null
    if (v && w !== null && !Object.hasOwn(waarden, v.code)) waarden[v.code] = w
    else rest.push([n.trim(), t.trim()])
  }
  for (const [n, t] of rest) {
    const v = opNaam.get(kaal(n)), w = v ? lees(v, t) : null
    if (v && w !== null) {
      if (!Object.hasOwn(waarden, v.code)) { waarden[v.code] = w; continue }
      if (JSON.stringify(waarden[v.code]) === JSON.stringify(w)) continue
    }
    if (!extra.some(([a, b]) => a === n && b === t)) extra.push([n, t])
  }
  return { waarden, extra }
}

/** Maten voor het standaardblok "Attributes" van Medusa: millimeter en gram */
const MAAT = { height: ["EF000040", "hoogte", "mm"], width: ["EF000008", "breedte", "mm"], length: ["EF001438", "lengte", "mm"], weight: ["EF000167", "gewicht", "g"] } as const
export const maten = (k: Klasse | null, w: Waarden, x: Extra) => {
  const uit: Record<string, number> = {}
  for (const [veld, [code, naam, eenheid]] of Object.entries(MAAT)) {
    const v = k?.velden.find((q) => q.code === code), e = x.find(([n]) => kaal(n) === naam)
    const n = v && typeof w[code] === "number"
      ? naarEenheid(w[code] as number, v.eenheid, eenheid)
      : e && /[a-z]\s*$/i.test(e[1]) ? lees({ code: "", naam: "", etimNaam: "", soort: "N", eenheid, keuzes: [] }, e[1]) : null
    if (typeof n === "number" && n > 0) uit[veld] = n
  }
  return uit
}
