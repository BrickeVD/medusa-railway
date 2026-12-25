import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { zoekKlassen } from "../../../../lib/etim"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  res.json({ klassen: zoekKlassen(String(req.query.q ?? "").slice(0, 80)) })
}
