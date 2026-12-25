import { Button, Container, Drawer, Heading, IconButton, Input, Label, Select, Text, toast } from "@medusajs/ui"
import { Plus, Trash } from "@medusajs/icons"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useMemo, useState } from "react"

type Waarde = string | number | boolean | [number, number]
type Veld = { code: string; naam: string; etimNaam: string; soort: "A" | "L" | "N" | "R"; eenheid: string; keuzes: { code: string; naam: string }[] }
type Klasse = { code: string; naam: string; velden: Veld[] }
type Extra = [string, string][]
type Variant = { id: string; titel: string; sku: string; waarden: Record<string, Waarde>; extra: Extra | null; weg: string[] }
type Stand = { tonen: boolean; bewaard: boolean; klasse: Klasse | null; waarden: Record<string, Waarde>; extra: Extra; varianten: Variant[] }

const vraag = async <T,>(pad: string, body?: unknown): Promise<T> => {
  const r = await fetch(`/admin/etim/${pad}`, {
    credentials: "include",
    ...(body !== undefined && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.message || "Er ging iets mis. Probeer het opnieuw.")
  return j
}

const toon = (n: number) => String(n).replace(".", ",")
const tekst = (v: Veld, w: Waarde | undefined) => {
  if (w === undefined) return "-"
  const e = v.eenheid ? ` ${v.eenheid}` : ""
  if (typeof w === "boolean") return w ? "Ja" : "Nee"
  if (Array.isArray(w)) return w[0] === w[1] ? `${toon(w[0])}${e}` : `${toon(w[0])} tot ${toon(w[1])}${e}`
  if (typeof w === "number") return `${toon(w)}${e}`
  return v.keuzes.find((k) => k.code === w)?.naam ?? w
}

const Rij = ({ naam, waarde, eigen }: { naam: string; waarde: string; eigen?: boolean }) => (
  <div className="text-ui-fg-subtle grid grid-cols-2 items-start gap-x-3 px-6 py-3">
    <Text size="small" weight="plus" leading="compact" className="break-words">{naam}</Text>
    <Text size="small" leading="compact" className={`break-words ${eigen ? "text-ui-fg-base font-medium" : ""}`}>{waarde}</Text>
  </div>
)

/* In het formulier is alles tekst, zodat je ook half getypte getallen kunt zien */
type Vorm = Record<string, string | [string, string]>
const naarVorm = (k: Klasse | null, w: Record<string, Waarde>): Vorm =>
  Object.fromEntries((k?.velden ?? []).map((v) => {
    const x = w[v.code]
    if (v.soort === "R") return [v.code, Array.isArray(x) ? [toon(x[0]), x[0] === x[1] ? "" : toon(x[1])] : ["", ""]]
    return [v.code, x === undefined ? "" : typeof x === "number" ? toon(x) : typeof x === "boolean" ? (x ? "ja" : "nee") : String(x)]
  }))
const getal = (t: string) => { const s = t.trim().replace(",", "."); return /^[+-]?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN }
const lees = (v: Veld, x: string | [string, string] | undefined): { w?: Waarde; fout?: string } => {
  if (Array.isArray(x)) {
    if (!x[0].trim() && !x[1].trim()) return {}
    // Eén getal volstaat als er geen bereik is
    const a = getal(x[0] || x[1]), b = getal(x[1] || x[0])
    if (Number.isNaN(a) || Number.isNaN(b)) return { fout: "Vul getallen in, zonder eenheid." }
    return a > b ? { fout: "Het eerste getal moet het kleinste zijn." } : { w: [a, b] }
  }
  if (!x?.trim()) return {}
  if (v.soort === "L") return { w: x === "ja" }
  if (v.soort === "A") return { w: x }
  const n = getal(x)
  return Number.isNaN(n) ? { fout: "Vul een getal in, zonder eenheid." } : { w: n }
}

const LEEG = "__leeg"
const Keuze = ({ v, waarde, zet }: { v: Veld; waarde: string; zet: (x: string) => void }) => (
  <Select value={waarde || LEEG} onValueChange={(x) => zet(x === LEEG ? "" : x)}>
    <Select.Trigger id={v.code}><Select.Value /></Select.Trigger>
    <Select.Content>
      <Select.Item value={LEEG}>Niet ingevuld</Select.Item>
      {(v.soort === "L" ? [{ code: "ja", naam: "Ja" }, { code: "nee", naam: "Nee" }] : v.keuzes).map((k) => (
        <Select.Item key={k.code} value={k.code}>{k.naam}</Select.Item>
      ))}
    </Select.Content>
  </Select>
)

const VeldInvoer = ({ v, x, fout, zet }: { v: Veld; x: string | [string, string]; fout?: string; zet: (x: string | [string, string]) => void }) => (
  <div className="flex flex-col gap-y-1.5">
    <Label size="small" weight="plus" htmlFor={v.code}>{v.naam}{v.eenheid ? ` (${v.eenheid})` : ""}</Label>
    {v.soort === "A" || v.soort === "L" ? (
      <Keuze v={v} waarde={x as string} zet={zet} />
    ) : v.soort === "R" ? (
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-x-2">
        <Input id={v.code} inputMode="text" aria-label={`${v.naam}, van`} value={x[0]} aria-invalid={!!fout} onChange={(e) => zet([e.target.value, x[1]])} />
        <Text size="small" className="text-ui-fg-subtle">tot</Text>
        <Input inputMode="text" aria-label={`${v.naam}, tot`} value={x[1]} aria-invalid={!!fout} onChange={(e) => zet([x[0], e.target.value])} />
      </div>
    ) : (
      <Input id={v.code} inputMode="decimal" value={x as string} aria-invalid={!!fout} onChange={(e) => zet(e.target.value)} />
    )}
    {fout && <Text size="small" className="text-ui-fg-error">{fout}</Text>}
  </div>
)

const KlasseKiezer = ({ klasse, kies }: { klasse: Klasse | null; kies: (k: Klasse) => void }) => {
  const [open, zetOpen] = useState(!klasse), [q, zetQ] = useState("")
  const { data, isFetching } = useQuery({ queryKey: ["etim", "zoek", q], enabled: open && q.trim().length > 1, queryFn: () => vraag<{ klassen: { code: string; naam: string }[] }>(`klassen?q=${encodeURIComponent(q)}`) })
  if (!open)
    return (
      <div className="flex items-start justify-between gap-x-3">
        <div>
          <Text size="small" weight="plus">{klasse?.naam}</Text>
          <Text size="small" className="text-ui-fg-subtle">{klasse?.code}</Text>
        </div>
        <Button size="small" variant="secondary" type="button" onClick={() => zetOpen(true)}>Wijzigen</Button>
      </div>
    )
  return (
    <div className="flex flex-col gap-y-2">
      <Label size="small" weight="plus" htmlFor="etim-klasse">Zoek een ETIM-klasse</Label>
      <Input id="etim-klasse" type="search" placeholder="Bijvoorbeeld installatieautomaat" value={q} onChange={(e) => zetQ(e.target.value)} />
      {q.trim().length > 1 && (
        <div className="border-ui-border-base max-h-64 divide-y overflow-y-auto rounded-lg border">
          {(data?.klassen ?? []).map((k) => (
            <button key={k.code} type="button" className="hover:bg-ui-bg-base-hover block w-full px-3 py-2.5 text-left"
              onClick={async () => { try { kies((await vraag<{ klasse: Klasse }>(`klassen/${k.code}`)).klasse); zetOpen(false); zetQ("") } catch (e) { toast.error((e as Error).message) } }}>
              <Text size="small" weight="plus">{k.naam}</Text>
              <Text size="xsmall" className="text-ui-fg-subtle">{k.code}</Text>
            </button>
          ))}
          {data && !data.klassen.length && !isFetching && <Text size="small" className="text-ui-fg-subtle px-3 py-2.5">Niets gevonden. Probeer een ander woord.</Text>}
        </div>
      )}
      {klasse && <Button size="small" variant="transparent" type="button" className="self-start" onClick={() => zetOpen(false)}>Toch niet wijzigen</Button>}
    </div>
  )
}

const Formulier = ({ s, variant, productId, klaar }: { s: Stand; variant?: Variant; productId: string; klaar: () => void }) => {
  const begin = useMemo(() => { const w = { ...s.waarden, ...variant?.waarden }; variant?.weg.forEach((c) => delete w[c]); return w }, [])
  const [klasse, zetKlasse] = useState(s.klasse), [vorm, zetVorm] = useState<Vorm>(() => naarVorm(s.klasse, begin))
  const [extra, zetExtra] = useState<Extra>(() => (variant?.extra ?? s.extra).map(([a, b]) => [a, b])), [fouten, zetFouten] = useState<Record<string, string>>({})
  const [bezig, zetBezig] = useState(false), qc = useQueryClient()

  const [verhuisd, zetVerhuisd] = useState<string[]>([])
  /* Een andere klasse: wat daar ook bestaat blijft staan, de rest verhuist naar de extra eigenschappen. Zo gaat er niets verloren */
  const kies = (k: Klasse) => {
    if (k.code === klasse?.code) return
    const nieuw = naarVorm(k, {}), over: Extra = []
    for (const v of klasse?.velden ?? []) {
      const { w, fout } = lees(v, vorm[v.code])
      if (fout || w === undefined) continue
      const past = (x: Veld) => x.soort === v.soort && x.eenheid === v.eenheid && (v.soort !== "A" || x.keuzes.some((q) => q.code === w))
      const doel = k.velden.find((x) => x.code === v.code && past(x)) ?? k.velden.find((x) => x.naam === v.naam && past(x))
      if (doel) nieuw[doel.code] = vorm[v.code]
      else over.push([v.naam, tekst(v, w)])
    }
    zetKlasse(k); zetVorm(nieuw); zetFouten({}); zetExtra((L) => [...L, ...over]); zetVerhuisd(over.map(([n]) => n))
  }

  const bewaar = async () => {
    if (!klasse) return toast.error("Kies eerst een ETIM-klasse.")
    const F: Record<string, string> = {}, W: Record<string, Waarde> = {}
    for (const v of klasse.velden) { const r = lees(v, vorm[v.code]); if (r.fout) F[v.code] = r.fout; else if (r.w !== undefined) W[v.code] = r.w }
    zetFouten(F)
    const eerste = Object.keys(F)[0]
    if (eerste) { document.getElementById(eerste)?.scrollIntoView({ block: "center" }); return }
    zetBezig(true)
    try {
      await vraag(`producten/${productId}`, { ...(variant ? { variant_id: variant.id } : { klasse: klasse.code }), waarden: W, extra })
      await qc.invalidateQueries()
      toast.success("Eigenschappen bewaard")
      klaar()
    } catch (e) { toast.error((e as Error).message) } finally { zetBezig(false) }
  }

  return (
    <>
      <Drawer.Body className="flex flex-col gap-y-6 overflow-y-auto">
        {!variant && <KlasseKiezer klasse={klasse} kies={kies} />}
        {verhuisd.length > 0 && (
          <Text size="small" className="text-ui-fg-subtle">Bestaat niet in deze klasse en staat nu bij de extra eigenschappen: {verhuisd.join(", ")}.</Text>
        )}
        {klasse && (
          <div className="flex flex-col gap-y-4">
            {klasse.velden.map((v) => (
              <VeldInvoer key={v.code} v={v} x={vorm[v.code] ?? (v.soort === "R" ? ["", ""] : "")} fout={fouten[v.code]} zet={(x) => zetVorm((o) => ({ ...o, [v.code]: x }))} />
            ))}
          </div>
        )}
        <div className="flex flex-col gap-y-3">
          <div>
            <Heading level="h3">Extra eigenschappen</Heading>
            <Text size="small" className="text-ui-fg-subtle">Wat niet in de ETIM-klasse past.</Text>
          </div>
          {extra.map(([n, w], i) => (
            <div key={i} className="border-ui-border-base grid grid-cols-[1fr_auto] items-center gap-2 rounded-lg border p-2">
              <div className="col-span-2"><Input aria-label="Naam" placeholder="Naam" value={n} onChange={(e) => zetExtra((L) => L.map((r, j) => (j === i ? [e.target.value, r[1]] : r)))} /></div>
              <Input aria-label={`Waarde van ${n || "nieuwe eigenschap"}`} placeholder="Waarde" value={w} onChange={(e) => zetExtra((L) => L.map((r, j) => (j === i ? [r[0], e.target.value] : r)))} />
              <IconButton type="button" variant="transparent" aria-label={`${n || "Regel"} verwijderen`} onClick={() => zetExtra((L) => L.filter((_, j) => j !== i))}><Trash /></IconButton>
            </div>
          ))}
          <Button size="small" variant="secondary" type="button" className="self-start" onClick={() => zetExtra((L) => [...L, ["", ""]])}><Plus /> Eigenschap toevoegen</Button>
        </div>
      </Drawer.Body>
      <Drawer.Footer>
        <Drawer.Close asChild><Button size="small" variant="secondary">Annuleren</Button></Drawer.Close>
        <Button size="small" onClick={bewaar} isLoading={bezig}>Bewaren</Button>
      </Drawer.Footer>
    </>
  )
}

export const EtimBlok = ({ productId, variantId }: { productId: string; variantId?: string }) => {
  const [open, zetOpen] = useState(false)
  const { data: s, error } = useQuery({ queryKey: ["etim", "product", productId], queryFn: () => vraag<Stand>(`producten/${productId}`) })
  if (error) return <Container><Text size="small" className="text-ui-fg-error">De eigenschappen konden niet geladen worden. Vernieuw de pagina.</Text></Container>
  if (!s?.tonen) return null
  const variant = variantId ? s.varianten.find((v) => v.id === variantId) : undefined
  if (variantId && (!variant || s.varianten.length < 2)) return null
  const W = { ...s.waarden, ...variant?.waarden }
  variant?.weg.forEach((c) => delete W[c])
  const velden = s.klasse?.velden ?? [], extra = variant?.extra ?? s.extra, vol = velden.filter((v) => W[v.code] !== undefined).length
  const perKleur = (v: Veld) => !variantId && W[v.code] === undefined && s.varianten.some((x) => x.waarden[v.code] !== undefined)
  return (
    <Container className="divide-y p-0">
      <div className="flex items-start justify-between gap-x-3 px-6 py-4">
        <div>
          <Heading level="h2">Eigenschappen</Heading>
          <Text size="small" className="text-ui-fg-subtle">{s.klasse ? `${vol} van ${velden.length} ingevuld` : "Nog geen ETIM-klasse gekozen"}</Text>
        </div>
        <Drawer open={open} onOpenChange={zetOpen}>
          <Drawer.Trigger asChild><Button size="small" variant="secondary">Bewerken</Button></Drawer.Trigger>
          <Drawer.Content>
            <Drawer.Header>
              <Drawer.Title>{variant ? `Eigenschappen van ${variant.titel}` : "Eigenschappen"}</Drawer.Title>
              <Drawer.Description>{variant ? "Wat je hier wijzigt, geldt enkel voor deze variant." : s.varianten.length > 1 ? "Dit geldt voor alle varianten samen." : "Wat je hier bewaart, verschijnt ook in de winkel."}</Drawer.Description>
            </Drawer.Header>
            {open && <Formulier s={s} variant={variant} productId={productId} klaar={() => zetOpen(false)} />}
          </Drawer.Content>
        </Drawer>
      </div>
      {s.klasse && <Rij naam="ETIM-klasse" waarde={`${s.klasse.naam.replace(/\//g, "/\u200b")} (${s.klasse.code})`} />}
      {velden.map((v) => <Rij key={v.code} naam={v.naam} waarde={perKleur(v) ? "Verschilt per variant" : tekst(v, W[v.code])} eigen={!!variant && variant.waarden[v.code] !== undefined} />)}
      {!variantId && s.varianten.length > 1 && s.varianten.some((x) => x.extra) && <Rij naam="Extra eigenschappen" waarde="Verschilt per variant" />}
      {extra.length > 0 && <div className="bg-ui-bg-subtle px-6 py-2"><Text size="small" weight="plus">Extra eigenschappen</Text></div>}
      {extra.map(([n, w], i) => <Rij key={i} naam={n} waarde={w} />)}
    </Container>
  )
}
