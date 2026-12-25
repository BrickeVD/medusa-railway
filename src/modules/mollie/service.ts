import { createMollieClient } from "@mollie/api-client"
import type { MollieClient, Payment } from "@mollie/api-client"
import {
  AbstractPaymentProvider,
  BigNumber,
  MedusaError,
  PaymentActions,
  PaymentSessionStatus,
} from "@medusajs/framework/utils"
import type {
  AuthorizePaymentInput,
  AuthorizePaymentOutput,
  BigNumberInput,
  CancelPaymentInput,
  CancelPaymentOutput,
  CapturePaymentInput,
  CapturePaymentOutput,
  DeletePaymentInput,
  DeletePaymentOutput,
  GetPaymentStatusInput,
  GetPaymentStatusOutput,
  InitiatePaymentInput,
  InitiatePaymentOutput,
  Logger,
  ProviderWebhookPayload,
  RefundPaymentInput,
  RefundPaymentOutput,
  RetrievePaymentInput,
  RetrievePaymentOutput,
  UpdatePaymentInput,
  UpdatePaymentOutput,
  WebhookActionResult,
} from "@medusajs/framework/types"

export type MollieOptions = {
  apiKey: string
  /** Publiek adres van Medusa; Mollie meldt daar elke statuswijziging. */
  serverUrl: string
  /** Publiek adres van de winkel; klanten worden alleen daarheen teruggestuurd. */
  storefrontUrl: string
  /** Andere winkels op dezelfde Medusa die ook met Mollie afrekenen */
  extraWinkels?: string[]
  description?: string
  /** Alleen voor tests tegen een nagebootste Mollie. */
  apiEndpoint?: string
}

const CENT = 100
const toCents = (n: BigNumberInput) =>
  Math.round(new BigNumber(n).numeric * CENT)
const money = (cents: number, currency: string) => ({
  value: (cents / CENT).toFixed(2),
  currency: currency.toUpperCase(),
})

/**
 * Betalen op de betaalpagina van Mollie (Bancontact, kaart, KBC, Belfius ...).
 * Mollie int meteen, dus een betaalde betaling is in Medusa ook al "captured".
 */
class MollieProviderService extends AbstractPaymentProvider<MollieOptions> {
  static identifier = "mollie"

  protected readonly logger_: Logger
  protected readonly options_: MollieOptions
  protected readonly mollie_: MollieClient

  static validateOptions(options: Record<string, unknown>) {
    for (const key of ["apiKey", "serverUrl", "storefrontUrl"]) {
      if (!options[key]) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Mollie: optie "${key}" ontbreekt`
        )
      }
    }
  }

  constructor(container: { logger: Logger }, options: MollieOptions) {
    super(container, options)
    this.logger_ = container.logger
    this.options_ = options
    this.mollie_ = createMollieClient({
      apiKey: options.apiKey,
      ...(options.apiEndpoint ? { apiEndpoint: options.apiEndpoint } : {}),
    })
  }

  async initiatePayment({
    amount,
    currency_code,
    data,
    context,
  }: InitiatePaymentInput): Promise<InitiatePaymentOutput> {
    const returnUrl = this.checkUrl(data?.return_url, "return_url")
    const cancelUrl = data?.cancel_url
      ? this.checkUrl(data.cancel_url, "cancel_url")
      : undefined

    const payment = await this.mollie_.payments.create({
      amount: money(toCents(amount), currency_code),
      description: this.options_.description ?? "Bestelling",
      redirectUrl: returnUrl,
      cancelUrl,
      webhookUrl: `${this.options_.serverUrl}/hooks/payment/mollie_mollie`,
      metadata: { session_id: data?.session_id },
      ...(context?.idempotency_key
        ? { idempotencyKey: context.idempotency_key }
        : {}),
    })

    return {
      id: payment.id,
      status: PaymentSessionStatus.PENDING,
      data: {
        ...this.summary(payment),
        session_id: data?.session_id,
        return_url: returnUrl,
        cancel_url: cancelUrl,
      },
    }
  }

  async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    const id = input.data?.id as string | undefined
    if (id) {
      const payment = await this.mollie_.payments.get(id)
      const wanted = money(toCents(input.amount), input.currency_code)
      if (
        payment.amount.value === wanted.value &&
        payment.amount.currency === wanted.currency
      ) {
        return { data: input.data }
      }
      // Het bedrag van een Mollie-betaling ligt vast: sluit de oude en maak een nieuwe.
      await this.close(payment)
    }
    const { data, status } = await this.initiatePayment({
      ...input,
      context: { ...input.context, idempotency_key: undefined },
    })
    return { data, status }
  }

  async authorizePayment(
    input: AuthorizePaymentInput
  ): Promise<AuthorizePaymentOutput> {
    return this.getPaymentStatus(input)
  }

  async getPaymentStatus({
    data,
  }: GetPaymentStatusInput): Promise<GetPaymentStatusOutput> {
    const payment = await this.mollie_.payments.get(this.paymentId(data))
    return {
      status: this.status(payment),
      data: { ...data, ...this.summary(payment) },
    }
  }

  async retrievePayment({
    data,
  }: RetrievePaymentInput): Promise<RetrievePaymentOutput> {
    const payment = await this.mollie_.payments.get(this.paymentId(data))
    return { data: { ...data, ...this.summary(payment) } }
  }

  async capturePayment({
    data,
  }: CapturePaymentInput): Promise<CapturePaymentOutput> {
    const payment = await this.mollie_.payments.get(this.paymentId(data))
    if (payment.status !== "paid") {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Mollie-betaling ${payment.id} is niet betaald (${payment.status})`
      )
    }
    return { data: { ...data, ...this.summary(payment) } }
  }

  async refundPayment({
    data,
    amount,
    context,
  }: RefundPaymentInput): Promise<RefundPaymentOutput> {
    const payment = await this.mollie_.payments.get(this.paymentId(data))
    await this.mollie_.paymentRefunds.create({
      paymentId: payment.id,
      amount: money(toCents(amount), payment.amount.currency),
      ...(context?.idempotency_key
        ? { idempotencyKey: context.idempotency_key }
        : {}),
    })
    return { data }
  }

  /**
   * Medusa roept dit ook aan als een bestelling na het betalen alsnog mislukt.
   * Is er al betaald, dan krijgt de klant het resterende bedrag terug.
   */
  async cancelPayment({
    data,
    context,
  }: CancelPaymentInput): Promise<CancelPaymentOutput> {
    if (!data?.id) {
      return { data }
    }
    const payment = await this.mollie_.payments.get(this.paymentId(data))
    if (payment.status === "paid") {
      const left =
        toCents(payment.amount.value) -
        toCents(payment.amountRefunded?.value ?? 0)
      if (left > 0) {
        this.logger_.warn(
          `Mollie: ${payment.id} was al betaald en wordt terugbetaald`
        )
        await this.mollie_.paymentRefunds.create({
          paymentId: payment.id,
          amount: money(left, payment.amount.currency),
          ...(context?.idempotency_key
            ? { idempotencyKey: `cancel-${context.idempotency_key}` }
            : {}),
        })
      }
    } else {
      await this.close(payment)
    }
    return { data }
  }

  async deletePayment({
    data,
  }: DeletePaymentInput): Promise<DeletePaymentOutput> {
    if (data?.id) {
      await this.close(await this.mollie_.payments.get(this.paymentId(data)))
    }
    return { data }
  }

  /**
   * De melding van Mollie bevat alleen een id en is niet ondertekend. Daarom
   * telt enkel wat Mollie zelf over die betaling antwoordt.
   */
  async getWebhookActionAndData({
    data,
  }: ProviderWebhookPayload["payload"]): Promise<WebhookActionResult> {
    const id = data?.id
    if (typeof id !== "string" || !/^tr_\w+$/.test(id)) {
      return { action: PaymentActions.NOT_SUPPORTED }
    }

    let payment: Payment
    try {
      payment = await this.mollie_.payments.get(id)
    } catch (e: any) {
      if (e?.statusCode === 404) {
        return { action: PaymentActions.NOT_SUPPORTED }
      }
      throw e
    }

    const session_id = (payment.metadata as { session_id?: string } | null)
      ?.session_id
    // Mollie meldt ook terugbetalingen; die zijn in Medusa al verwerkt.
    if (!session_id || toCents(payment.amountRefunded?.value ?? 0) > 0) {
      return { action: PaymentActions.NOT_SUPPORTED }
    }

    const payload = {
      session_id,
      amount: new BigNumber(payment.amount.value),
    }
    switch (payment.status) {
      case "paid":
        return { action: PaymentActions.SUCCESSFUL, data: payload }
      case "authorized":
        return { action: PaymentActions.AUTHORIZED, data: payload }
      case "canceled":
        return { action: PaymentActions.CANCELED, data: payload }
      case "failed":
      case "expired":
        return { action: PaymentActions.FAILED, data: payload }
      default:
        return { action: PaymentActions.PENDING, data: payload }
    }
  }

  private status(payment: Payment): PaymentSessionStatus {
    switch (payment.status) {
      case "paid":
        return PaymentSessionStatus.CAPTURED
      case "authorized":
        return PaymentSessionStatus.AUTHORIZED
      case "canceled":
        return PaymentSessionStatus.CANCELED
      case "failed":
      case "expired":
        return PaymentSessionStatus.ERROR
      default:
        return PaymentSessionStatus.PENDING
    }
  }

  private async close(payment: Payment) {
    if (payment.status === "paid" || payment.status === "authorized") {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Mollie-betaling ${payment.id} is al betaald`
      )
    }
    if (payment.isCancelable) {
      await this.mollie_.payments.cancel(payment.id)
    }
  }

  private summary(payment: Payment) {
    return {
      id: payment.id,
      mollie_status: payment.status,
      method: payment.method ?? null,
      checkout_url: payment.getCheckoutUrl() ?? null,
    }
  }

  private paymentId(data?: Record<string, unknown>) {
    if (typeof data?.id !== "string") {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Mollie: betaling zonder id"
      )
    }
    return data.id
  }

  private checkUrl(value: unknown, name: string) {
    const ok =
      typeof value === "string" &&
      URL.canParse(value) &&
      [this.options_.storefrontUrl, ...(this.options_.extraWinkels ?? [])].some(
        (w) => new URL(value).origin === new URL(w).origin
      )
    if (!ok) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Mollie: ${name} moet een adres van de winkel zijn (STOREFRONT_URL)`
      )
    }
    return value as string
  }
}

export default MollieProviderService
