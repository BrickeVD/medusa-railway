import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminProduct, DetailWidgetProps } from "@medusajs/framework/types"
import { EtimBlok } from "../lib/etim"

const Widget = ({ data }: DetailWidgetProps<AdminProduct>) => <EtimBlok productId={data.id} />

export const config = defineWidgetConfig({ zone: "product.details.side.after" })
export default Widget
