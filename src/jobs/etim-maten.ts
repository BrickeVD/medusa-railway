import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { vulMaten } from "../lib/etim/product"

/** Elke nacht: maten uit de eigenschappen naar het blok "Attributes", enkel waar dat nog leeg is */
export default async function etimMaten(container: MedusaContainer) {
  const n = await vulMaten(container)
  container.resolve(ContainerRegistrationKeys.LOGGER).info(`[etim] maten ingevuld bij ${n.producten} producten en ${n.varianten} varianten`)
}

export const config = { name: "etim-maten", schedule: "20 2 * * *" }
