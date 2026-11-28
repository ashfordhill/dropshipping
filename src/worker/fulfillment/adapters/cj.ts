import { cjConfigSchema } from "../../../shared/admin/vendor-config.ts";
import { decidePayment, NO_AUTO_PAY, PAYMENT_WAIT_REASONS } from "../../../shared/orders/auto-pay.ts";
import { addressLine, centsFromAmount, trimBase, vendorOrderKey, VendorTransientError } from "./http";
import { APPROVE_PAYMENT_TASK_KIND, VendorNotConfiguredError, type PlaceOrderRequest, type PlaceOrderResult, type VendorAdapter, type VendorStatusUpdate } from "./types";

// OF-03, OF-05: CJdropshipping API 2.0 (BUILD_PLAN Section 2). The order is created without payment
// (`payType=3`) and paid from the account balance with `payBalanceV2` only once the policy allows it: the
// vendor has auto-pay on and the payment is within its limit, or the operator has approved it. Our own
// `orderNumber` is the idempotency key: the order is looked up by it before it is created.
//
// Endpoints and fields are from CJ's published API 2.0 reference (developers.cjdropshipping.com): auth,
// shopping/order/createOrderV2, shopping/pay/payBalanceV2, shopping/order/getOrderDetail. The offer's
// `vendor_sku` is the CJ variant id (`vid`); its adapter config names the shipping method:
// `{"logisticName":"CJPacket Ordinary","fromCountryCode":"CN"}`.

export const CJ_DEFAULT_BASE = "https://developers.cjdropshipping.com/api2.0/v1";
const DAY_MS = 86_400_000;


interface Envelope<T = Record<string, unknown>> {
  code: number;
  result: boolean;
  message?: string;
  data: T | null;
}

interface TokenRow {
  access_token: string;
  access_expires_at: string;
  refresh_token: string;
  refresh_expires_at: string;
}

const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

/** CJ's error codes for "no such order". */
const ORDER_NOT_FOUND = new Set([1600300, 1603100]);

export class CjClient {
  constructor(private readonly env: Env) {}

  private get base(): string {
    return trimBase(this.env.CJ_API_BASE, CJ_DEFAULT_BASE);
  }

  private async raw<T>(method: "GET" | "POST", path: string, options: { body?: unknown; token?: string } = {}): Promise<Envelope<T>> {
    const response = await fetch(`${this.base}${path}`, {
      method,
      headers: { "content-type": "application/json", ...(options.token ? { "CJ-Access-Token": options.token } : {}) },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });
    if (response.status >= 500 || response.status === 429) throw new VendorTransientError(`CJ answered HTTP ${response.status}`);
    const envelope = (await response.json().catch(() => null)) as Envelope<T> | null;
    if (!envelope || typeof envelope.code !== "number") throw new VendorTransientError("CJ sent an answer that is not its usual envelope");
    // 1600000 "system busy" and 1600200 "too many requests" clear on their own.
    if (envelope.code === 1600000 || envelope.code === 1600200) throw new VendorTransientError(`CJ is busy (${envelope.code})`);
    return envelope;
  }

  /** The token to send. Reuses the stored one, refreshes it, or asks for a new one with the API key (180-day lives). */
  private async token(force = false): Promise<string> {
    const apiKey = this.env.CJ_API_KEY;
    if (!apiKey) throw new VendorNotConfiguredError("cj", "CJ_API_KEY is not set");
    const row = await this.env.DB.prepare("SELECT access_token, access_expires_at, refresh_token, refresh_expires_at FROM vendor_tokens WHERE adapter = 'cj'").first<TokenRow>();
    const now = Date.now();
    if (!force && row && Date.parse(row.access_expires_at) - now > DAY_MS) return row.access_token;

    let data: Record<string, string> | null = null;
    if (row && Date.parse(row.refresh_expires_at) - now > DAY_MS) {
      const refreshed = await this.raw<Record<string, string>>("POST", "/authentication/refreshAccessToken", { body: { refreshToken: row.refresh_token } });
      if (refreshed.result && refreshed.data?.accessToken) data = refreshed.data;
    }
    if (!data) {
      const issued = await this.raw<Record<string, string>>("POST", "/authentication/getAccessToken", { body: { apiKey } });
      if (!issued.result || !issued.data?.accessToken) throw new Error(`CJ refused the API key (${issued.code})`);
      data = issued.data;
    }
    await this.env.DB
      .prepare(
        `INSERT INTO vendor_tokens (adapter, access_token, access_expires_at, refresh_token, refresh_expires_at, updated_at) VALUES ('cj', ?1, ?2, ?3, ?4, ?5)
         ON CONFLICT (adapter) DO UPDATE SET access_token = ?1, access_expires_at = ?2, refresh_token = ?3, refresh_expires_at = ?4, updated_at = ?5`,
      )
      .bind(data.accessToken, data.accessTokenExpiryDate, data.refreshToken, data.refreshTokenExpiryDate, new Date().toISOString())
      .run();
    return data.accessToken;
  }

  /** An authenticated call. An "authentication failed" answer gets one new token and one more try. */
  async call<T = Record<string, unknown>>(method: "GET" | "POST", path: string, body?: unknown): Promise<Envelope<T>> {
    let answer = await this.raw<T>(method, path, { ...(body !== undefined ? { body } : {}), token: await this.token() });
    if (answer.code === 1600001) answer = await this.raw<T>(method, path, { ...(body !== undefined ? { body } : {}), token: await this.token(true) });
    return answer;
  }

  async shipmentId(orderNumber: string): Promise<string> {
    const row = await this.env.DB.prepare("SELECT data FROM vendor_order_data WHERE adapter = 'cj' AND order_key = ?1").bind(orderNumber).first<{ data: string }>();
    return row ? str((JSON.parse(row.data) as Record<string, unknown>).shipmentOrderId) : "";
  }

  async keepShipmentId(orderNumber: string, shipmentOrderId: string): Promise<void> {
    await this.env.DB
      .prepare("INSERT INTO vendor_order_data (adapter, order_key, data, updated_at) VALUES ('cj', ?1, ?2, ?3) ON CONFLICT (adapter, order_key) DO UPDATE SET data = ?2, updated_at = ?3")
      .bind(orderNumber, JSON.stringify({ shipmentOrderId }), new Date().toISOString())
      .run();
  }

  /** Looks an order up by our `orderNumber` (or CJ's id). Null when CJ has no such order. */
  async orderDetail(orderId: string): Promise<Record<string, unknown> | null> {
    const answer = await this.call("GET", `/shopping/order/getOrderDetail?orderId=${encodeURIComponent(orderId)}`);
    if (answer.result && answer.data) return answer.data;
    if (ORDER_NOT_FOUND.has(answer.code)) return null;
    throw new Error(`CJ could not look up the order (${answer.code}: ${answer.message ?? "no message"})`);
  }
}



export class CjAdapter implements VendorAdapter {
  readonly kind = "api" as const;
  private readonly client: CjClient;

  constructor(
    env: Env,
    private readonly config: unknown,
  ) {
    if (!env.CJ_API_KEY) throw new VendorNotConfiguredError("cj", "CJ_API_KEY is not set");
    this.client = new CjClient(env);
  }

  static fromConfig(config: Record<string, unknown>, env: Env): CjAdapter {
    return new CjAdapter(env, config);
  }

  async placeOrder(req: PlaceOrderRequest): Promise<PlaceOrderResult> {
    const cfg = cjConfigSchema.safeParse(this.config);
    if (!cfg.success || req.item.vendorSku.trim() === "") {
      return { status: "needs_operator", task: { kind: "adapter_misconfigured", title: `${req.offer.vendorName ?? "CJ"}: this offer is missing its CJ settings`, detail: { offer: req.offer.id, needs: 'a vendor SKU (the CJ variant id) and {"logisticName":"..."} in the adapter settings' } } };
    }
    const orderNumber = await vendorOrderKey(req.orderNumber, req.idempotencyKey, 50);

    let order = await this.client.orderDetail(orderNumber);
    if (!order) {
      const created = await this.client.call<Record<string, unknown>>("POST", "/shopping/order/createOrderV2", {
        orderNumber,
        shippingCountryCode: req.shipTo.country,
        shippingCountry: req.shipTo.country,
        shippingProvince: req.shipTo.state,
        shippingCity: req.shipTo.city,
        shippingCustomerName: req.shipTo.name,
        shippingAddress: addressLine(req.shipTo),
        shippingZip: req.shipTo.postalCode,
        logisticName: cfg.data.logisticName,
        fromCountryCode: cfg.data.fromCountryCode,
        // OF-05: create only. Paying is a separate call, made when the policy allows it.
        payType: 3,
        platform: "Api",
        products: [{ vid: req.item.vendorSku, quantity: req.item.quantity }],
      });
      if (!created.result || !created.data) {
        if (created.code === 1600100) return { status: "rejected", reason: "address_invalid", detail: created.message ?? "CJ refused the order details" };
        return { status: "rejected", reason: "other", detail: `CJ code ${created.code}: ${created.message ?? "no message"}` };
      }
      order = created.data;
    }

    const cjOrderId = str(order.orderId) || str(order.cjOrderId);
    if (!cjOrderId) throw new Error("CJ accepted the order but sent no order id");
    // CJ's pay call takes the shipment id; its order lookup does not return it, so it is kept from the create call.
    const shipmentOrderId = str(order.shipmentOrderId) || (await this.client.shipmentId(orderNumber));
    if (str(order.shipmentOrderId)) await this.client.keepShipmentId(orderNumber, str(order.shipmentOrderId));
    const vendorOrderRef = cjOrderId;
    const amountCents = centsFromAmount(order.orderAmount) ?? centsFromAmount(order.productAmount) ?? req.offer.costCents * req.item.quantity;
    // CJ prices in US dollars.
    const decision = decidePayment(req.payment ?? NO_AUTO_PAY, amountCents, "USD");
    if (!decision.pay) {
      return {
        status: "needs_operator",
        task: {
          kind: APPROVE_PAYMENT_TASK_KIND,
          title: `Approve paying CJ for ${req.item.quantity} × ${req.item.title}`,
          detail: { vendorName: req.offer.vendorName ?? "CJ", vendorOrderRef, amountCents, currency: "USD", sku: req.item.sku, title: req.item.title, quantity: req.item.quantity, reason: decision.reason, why: PAYMENT_WAIT_REASONS[decision.reason], limitCents: req.payment?.limitCents ?? 0 },
        },
      };
    }

    // Already paid (the operator paid it in CJ's own screen, or an earlier attempt got this far): do not pay twice.
    const status = str(order.orderStatus);
    if (status === "" || status === "CREATED" || status === "UNPAID") {
      const paid = await this.client.call("POST", "/shopping/pay/payBalanceV2", { shipmentOrderId: shipmentOrderId || cjOrderId });
      if (!paid.result) {
        if (paid.code === 1600100) return { status: "needs_operator", task: { kind: "vendor_payment_failed", title: `CJ would not take payment for ${req.orderNumber}: ${paid.message ?? "no message"}`, detail: { vendorOrderRef, code: paid.code } } };
        throw new Error(`CJ payment failed (${paid.code}: ${paid.message ?? "no message"})`);
      }
    }
    return { status: "placed", vendorOrderRef, costCents: amountCents, currency: "USD", paidBy: decision.basis };
  }

  async getStatus(vendorOrderRef: string): Promise<VendorStatusUpdate> {
    const order = await this.client.orderDetail(vendorOrderRef);
    if (!order) return { status: "unknown", note: "CJ has no such order" };
    const tracking = str(order.trackNumber);
    const carrier = str(order.trackingProvider) || str(order.logisticName);
    switch (str(order.orderStatus)) {
      case "DELIVERED":
        return { status: "delivered", ...(tracking ? { trackingNumber: tracking } : {}), ...(carrier ? { carrier } : {}) };
      case "SHIPPED":
        // Shipped without a tracking number yet: confirmed until it has one.
        return tracking ? { status: "shipped", trackingNumber: tracking, ...(carrier ? { carrier } : {}) } : { status: "confirmed" };
      case "CANCELLED":
        return { status: "cancelled", note: "CJ cancelled the order" };
      case "PENDING":
      case "PROCESSING":
      case "UNSHIPPED":
        return { status: "confirmed" };
      default:
        return { status: "unknown" };
    }
  }
}
