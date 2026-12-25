import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { bewaar, geef } from "../../../../../lib/etim/product"
import type { Invoer } from "../../../../../lib/etim/product"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  res.json(await geef(req.scope, req.params.id))
}

/** Zonder waarden zet dit de oude kenmerken ongewijzigd om naar ETIM */
export const POST = async (req: AuthenticatedMedusaRequest<Invoer>, res: MedusaResponse) => {
  res.json(await bewaar(req.scope, req.params.id, (req.body ?? {}) as Invoer))
}
