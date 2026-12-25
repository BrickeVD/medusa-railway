import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { geefKlasse } from "../../../../../lib/etim"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const klasse = geefKlasse(req.params.code)
  if (!klasse) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Deze ETIM-klasse kennen we niet.")
  res.json({ klasse })
}
