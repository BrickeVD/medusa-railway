import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { herstel } from "../lib/etim/product"

/** Houdt de eigenschappen die iemand in Medusa bewaarde gelijk met wat de winkel leest */
export default async function etimBewaken({ event, container }: SubscriberArgs<{ id: string }>) {
  let id = event.data.id
  if (event.name === "product-variant.updated") {
    const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({ entity: "product_variant", fields: ["product_id"], filters: { id } })
    id = (data[0] as any)?.product_id
  }
  if (id && (await herstel(container, id))) container.resolve(ContainerRegistrationKeys.LOGGER).info(`[etim] ${id} teruggezet naar de eigenschappen uit Medusa`)
}

export const config: SubscriberConfig = { event: ["product.updated", "product-variant.updated"] }
