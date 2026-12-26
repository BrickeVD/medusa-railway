import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminOrder, DetailWidgetProps } from "@medusajs/framework/types"
import { Button, Checkbox, Container, Heading, Input, Label, Text, toast } from "@medusajs/ui"
import { useState } from "react"

/** Bij een bestelling van Miobra: mail de klant dat ze later komt */
const Widget = ({ data: o }: DetailWidgetProps<AdminOrder>) => {
  const m = (o.metadata ?? {}) as Record<string, unknown>
  const [reden, zetReden] = useState("")
  const [datum, zetDatum] = useState("")
  const [weg, zetWeg] = useState<string[]>([])
  const [bezig, zetBezig] = useState(false)
  const [log, zetLog] = useState(String(m.vertraging ?? ""))
  if (!["webshop", "zelfbouwplanner"].includes(String(m.bron)) || o.status === "canceled") return null

  const stuur = async () => {
    zetBezig(true)
    try {
      const r = await fetch(`/admin/miobra/bestellingen/${o.id}/vertraging`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ reden, datum, regels: weg }) })
      const j = await r.json()
      if (!r.ok) throw new Error(j.message)
      zetLog([log, j.regel].filter(Boolean).join("\n"))
      zetReden(""); zetDatum(""); zetWeg([])
      toast.success("De klant krijgt een mail")
    } catch (e) {
      toast.error((e as Error).message || "Versturen lukte niet")
    }
    zetBezig(false)
  }

  return (
    <Container className="flex flex-col gap-y-3">
      <Heading level="h2">Bestelling komt later</Heading>
      <Text size="small" className="text-ui-fg-subtle">Miobra mailt de klant de reden en de nieuwe datum.</Text>
      <div>
        <Label size="small" htmlFor="mv-datum">Nieuwe datum, mag leeg</Label>
        <Input id="mv-datum" type="date" value={datum} onChange={(e) => zetDatum(e.target.value)} />
      </div>
      <div>
        <Label size="small" htmlFor="mv-reden">Want...</Label>
        <Input id="mv-reden" placeholder="de fabrikant levert later" maxLength={200} value={reden} onChange={(e) => zetReden(e.target.value)} />
      </div>
      <div className="flex flex-col gap-y-1">
        <Text size="small">Waarop wachten we? Mag leeg.</Text>
        {(o.items ?? []).map((i) => (
          <label key={i.id} className="flex items-start gap-x-2">
            <Checkbox checked={weg.includes(i.id)} onCheckedChange={(v) => zetWeg(v ? [...weg, i.id] : weg.filter((x) => x !== i.id))} />
            <Text size="small">{i.quantity} × {i.product_title}</Text>
          </label>
        ))}
      </div>
      <Button size="small" variant="secondary" onClick={stuur} isLoading={bezig}>Mail de klant</Button>
      {log && <Text size="xsmall" className="whitespace-pre-line text-ui-fg-subtle">{log}</Text>}
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "order.details.side.after" })
export default Widget
