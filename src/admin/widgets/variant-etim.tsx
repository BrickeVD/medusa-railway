import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminProductVariant, DetailWidgetProps } from "@medusajs/framework/types"
import { EtimBlok } from "../lib/etim"

const Widget = ({ data }: DetailWidgetProps<AdminProductVariant>) =>
  data.product_id ? <EtimBlok productId={data.product_id} variantId={data.id} /> : null

export const config = defineWidgetConfig({ zone: "product_variant.details.side.after" })
export default Widget
