import { buckyDropConfigSchema } from "../../../shared/admin/vendor-config.ts";
import { decidePayment, NO_AUTO_PAY, PAYMENT_WAIT_REASONS } from "../../../shared/orders/auto-pay.ts";
import { md5Hex, timingSafeEqual, trimBase, vendorOrderKey, VendorTransientError, WebhookSignatureError } from "./http";
import { APPROVE_PAYMENT_TASK_KIND, VendorNotConfiguredError, type PlaceOrderRequest, type PlaceOrderResult, type VendorAdapter, type VendorStatusUpdate } from "./types";

// OF-03, OF-05: BuckyDrop OpenAPI v2 (BUILD_PLAN Section 2), written from its published reference
// (solution-api.buckydrop.com). Every request carries `appCode`, `timestamp` and `sign` in the URL, where
// `sign = MD5(appCode + jsonBody + timestamp + appSecret)`; the same rule signs the webhooks it sends us.
//
// A shop order has no separate pay call: BuckyDrop takes payment from the account balance once the order is
// in. So the operator's approval (OF-05) comes first: unless the policy allows the payment, the order is not
// created at all, and the operator is asked. Our `partnerOrderNo` is the idempotency key; BuckyDrop answers a
// repeat with error 70010136, which means the earlier call already succeeded.
//
// The offer's `vendor_sku` is BuckyDrop's `skuCode`; its adapter config holds the rest of the product:
// `{"spuCode":"...","platform":"TB","productPriceCny":12.34}` (the cost in yuan, two decimals), and optionally
// `"contactPhone"`, which BuckyDrop requires on every order and checkout does not collect.

export const BUCKYDROP_DEFAULT_BASE = "https://bdopenapi.buckydrop.com";
const PATHS = {
  create: "/api/rest/v2/adapt/adaptation/order/shop-order/create",
  detail: "/api/rest/v2/adapt/adaptation/order/detail",
  cancel: "/api/rest/v2/adapt/adaptation/order/shop-order/cancel",
  tracking: "/api/rest/v2/adapt/adaptation/logistics/query-info",
  parcel: "/api/rest/v2/adapt/adaptation/pkg/detail",
} as const;

const PLACEHOLDER_PHONE = "0000000000";

/** Already used, so the earlier call went through. */
export const ALREADY_CREATED = 70010136;
/** Concurrent duplicate, request too frequent, rate limit: all clear by themselves, so the step is retried. */
const TRANSIENT = new Set([70010102, 70011103, 70000015, 70000000, 70000020]);
const INSUFFICIENT_BALANCE = 70000028;


interface Answer {
  success: boolean;
  code: number;
  info?: string;
  data?: Record<string, any> | null;
}

export class BuckyDropAdapter implements VendorAdapter {
  readonly kind = "api" as const;
  private readonly appCode: string;
  private readonly appSecret: string;
  private readonly base: string;

  constructor(
    env: Env,
    private readonly config: unknown,
  ) {
    if (!env.BUCKYDROP_APP_CODE || !env.BUCKYDROP_APP_SECRET) throw new VendorNotConfiguredError("buckydrop", "BUCKYDROP_APP_CODE and BUCKYDROP_APP_SECRET are not set");
    this.appCode = env.BUCKYDROP_APP_CODE;
    this.appSecret = env.BUCKYDROP_APP_SECRET;
    this.base = trimBase(env.BUCKYDROP_API_BASE, BUCKYDROP_DEFAULT_BASE);
  }

  static fromConfig(config: Record<string, unknown>, env: Env): BuckyDropAdapter {
    return new BuckyDropAdapter(env, config);
  }

  /** `sign = MD5(appCode + body + timestamp + appSecret)` — used for our requests and for checking webhooks. */
  sign(body: string, timestamp: string): Promise<string> {
    return md5Hex(`${this.appCode}${body}${timestamp}${this.appSecret}`);
  }

  private async post(path: string, payload: Record<string, unknown>): Promise<Answer> {
    // The body is signed exactly as it is sent, and every try gets a fresh timestamp (they must be within 5 minutes).
    const body = JSON.stringify(payload);
    const timestamp = String(Date.now());
    const sign = await this.sign(body, timestamp);
    const response = await fetch(`${this.base}${path}?appCode=${encodeURIComponent(this.appCode)}&timestamp=${timestamp}&sign=${sign}`, { method: "POST", headers: { "content-type": "application/json" }, body });
    if (response.status >= 500 || response.status === 429) throw new VendorTransientError(`BuckyDrop answered HTTP ${response.status}`);
    const answer = (await response.json().catch(() => null)) as Answer | null;
    if (!answer || typeof answer.code !== "number") throw new VendorTransientError("BuckyDrop sent an answer that is not its usual envelope");
    // Failures come back as HTTP 200: `success` and `code` together say what happened.
    if (!answer.success && TRANSIENT.has(answer.code)) throw new VendorTransientError(`BuckyDrop said ${answer.code}: ${answer.info ?? "try again"}`);
    return answer;
  }

  private async detail(partnerOrderNo: string): Promise<Record<string, any> | null> {
    const answer = await this.post(PATHS.detail, { partnerOrderNo });
    return answer.success && answer.data ? answer.data : null;
  }

  async placeOrder(req: PlaceOrderRequest): Promise<PlaceOrderResult> {
    const cfg = buckyDropConfigSchema.safeParse(this.config);
    if (!cfg.success || req.item.vendorSku.trim() === "") {
      return { status: "needs_operator", task: { kind: "adapter_misconfigured", title: `${req.offer.vendorName ?? "BuckyDrop"}: this offer is missing its BuckyDrop settings`, detail: { offer: req.offer.id, needs: 'a vendor SKU (the BuckyDrop skuCode) and {"spuCode":"...","platform":"TB","productPriceCny":12.34} in the adapter settings' } } };
    }
    const partnerOrderNo = await vendorOrderKey(req.orderNumber, req.idempotencyKey, 32);
    const amountCents = req.offer.costCents * req.item.quantity;

    const decision = decidePayment(req.payment ?? NO_AUTO_PAY, amountCents, req.offer.currency);
    if (!decision.pay) {
      // Nothing is created yet: creating the order is what spends the money.
      return {
        status: "needs_operator",
        task: {
          kind: APPROVE_PAYMENT_TASK_KIND,
          title: `Approve ordering from BuckyDrop: ${req.item.quantity} × ${req.item.title}`,
          detail: { vendorName: req.offer.vendorName ?? "BuckyDrop", vendorOrderRef: partnerOrderNo, amountCents, currency: req.offer.currency, sku: req.item.sku, title: req.item.title, quantity: req.item.quantity, reason: decision.reason, why: PAYMENT_WAIT_REASONS[decision.reason], limitCents: req.payment?.limitCents ?? 0 },
        },
      };
    }

    const created = await this.post(PATHS.create, {
      partnerOrderNo,
      contactName: req.shipTo.name,
      // Required by BuckyDrop; checkout does not collect a phone number (see the offer's `contactPhone`).
      contactPhone: cfg.data.contactPhone ?? PLACEHOLDER_PHONE,
      country: req.shipTo.country,
      countryCode: req.shipTo.country,
      province: req.shipTo.state,
      city: req.shipTo.city,
      detailAddress: req.shipTo.line2 ? `${req.shipTo.line1}, ${req.shipTo.line2}` : req.shipTo.line1,
      postCode: req.shipTo.postalCode,
      productList: [
        {
          productCount: req.item.quantity,
          productName: req.item.title.slice(0, 500),
          skuCode: req.item.vendorSku,
          spuCode: cfg.data.spuCode,
          platform: cfg.data.platform,
          productPrice: cfg.data.productPriceCny,
          ...(cfg.data.productImage ? { productImage: cfg.data.productImage } : {}),
        },
      ],
    });
    if (created.success) return { status: "placed", vendorOrderRef: partnerOrderNo, costCents: amountCents, currency: req.offer.currency, paidBy: decision.basis };
    if (created.code === ALREADY_CREATED) {
      // An earlier call went through. Check the order is really there before saying so.
      if (await this.detail(partnerOrderNo)) return { status: "placed", vendorOrderRef: partnerOrderNo, costCents: amountCents, currency: req.offer.currency, paidBy: decision.basis };
      throw new VendorTransientError(`BuckyDrop says ${partnerOrderNo} was already used but cannot find it`);
    }
    if (created.code === INSUFFICIENT_BALANCE) {
      return { status: "needs_operator", task: { kind: "vendor_balance_low", title: `BuckyDrop account balance is too low to order ${req.orderNumber}`, detail: { vendorOrderRef: partnerOrderNo, code: created.code } } };
    }
    return { status: "rejected", reason: "other", detail: `BuckyDrop code ${created.code}: ${created.info ?? "no message"}` };
  }

  async getStatus(vendorOrderRef: string): Promise<VendorStatusUpdate> {
    const order = await this.detail(vendorOrderRef);
    if (!order) return { status: "unknown", note: "BuckyDrop has no such order" };
    const purchaseOrders = Array.isArray(order.poOrderList) ? (order.poOrderList as { orderStatus?: number }[]) : [];
    if (order.soOrderInfo?.orderStatus === 2 || (purchaseOrders.length > 0 && purchaseOrders.every((p) => p.orderStatus === 8))) return { status: "cancelled", note: "BuckyDrop cancelled the order" };

    const parcel = Array.isArray(order.orderPackageList) ? order.orderPackageList.find((p: any) => p?.packageInfo?.packageCode) : undefined;
    if (parcel) {
      const trace = await this.post(PATHS.tracking, { packageCode: parcel.packageInfo.packageCode });
      const t = trace.success ? trace.data : null;
      const trackingNumber = t?.carrierTraceNo || t?.providerTraceNo || t?.traceNo || "";
      const carrier = t?.destinationTraceInfo?.carrierName || t?.originTraceInfo?.carrierName || t?.serviceName || "";
      if (trackingNumber) {
        // traceStatus 3 is "delivered successfully".
        return { status: t?.traceStatus === 3 ? "delivered" : "shipped", trackingNumber: String(trackingNumber), ...(carrier ? { carrier: String(carrier) } : {}) };
      }
    }
    // Purchase order statuses from "ordered" (5) on mean the goods are being bought or are bought.
    if (purchaseOrders.some((p) => [5, 6, 7, 9, 10, 11, 12].includes(Number(p.orderStatus)))) return { status: "confirmed" };
    return { status: "unknown" };
  }

  async cancel(vendorOrderRef: string): Promise<void> {
    const answer = await this.post(PATHS.cancel, { partnerOrderNo: vendorOrderRef });
    if (!answer.success) throw new Error(`BuckyDrop would not cancel ${vendorOrderRef} (${answer.code}: ${answer.info ?? "no message"})`);
  }

  /**
   * Checks a webhook's signature, then reads it. `sign` is in the URL with `appCode` and `timestamp`, and
   * covers the raw body. Returns what it says about our orders, or null for a notice we do not act on.
   * Throws `WebhookSignatureError` for a bad signature.
   */
  async parseWebhook(request: Request): Promise<VendorStatusUpdate | null> {
    const url = new URL(request.url);
    const raw = await request.text();
    const given = url.searchParams.get("sign") ?? "";
    const timestamp = url.searchParams.get("timestamp") ?? "";
    if (url.searchParams.get("appCode") !== this.appCode || !given || !timestamp || !timingSafeEqual(given.toLowerCase(), await this.sign(raw, timestamp))) {
      throw new WebhookSignatureError("the webhook signature does not match");
    }
    let message: { notifyType?: unknown; notifyBody?: any };
    try {
      message = JSON.parse(raw);
    } catch {
      return null;
    }
    const type = String(message.notifyType ?? "");
    const body = message.notifyBody ?? {};
    // 16: delivery order status. 3 shipped and 4 completed mean the parcel has left; 5 is cancelled.
    if (type === "16" && Array.isArray(body.data?.partnerOrderNoList)) {
      const refs = body.data.partnerOrderNoList.filter((r: unknown): r is string => typeof r === "string");
      if ([3, 4].includes(Number(body.data.status))) return { status: "shipped", vendorOrderRefs: refs };
      if (Number(body.data.status) === 5) return { status: "cancelled", vendorOrderRefs: refs, note: "BuckyDrop cancelled the parcel" };
      return null;
    }
    // 10: order status. Cancelled is 8; ordered, shipped, delivered to the warehouse and stocked in mean it is confirmed.
    if (type === "10" && typeof body.data?.partnerOrderNo === "string") {
      const statuses = ((body.data.orderInfoList ?? []) as { orderStatus?: number }[]).map((o) => Number(o.orderStatus));
      if (body.event === "order.failed") return { status: "cancelled", vendorOrderRefs: [body.data.partnerOrderNo], note: body.data.failedInfo?.failMessage ?? "BuckyDrop could not create the order" };
      if (statuses.length > 0 && statuses.every((s) => s === 8)) return { status: "cancelled", vendorOrderRefs: [body.data.partnerOrderNo], note: "BuckyDrop cancelled the order" };
      if (statuses.some((s) => [5, 6, 7, 9].includes(s))) return { status: "confirmed", vendorOrderRefs: [body.data.partnerOrderNo] };
    }
    return null;
  }
}
