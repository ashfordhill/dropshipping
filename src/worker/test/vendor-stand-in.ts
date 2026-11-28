import { vi } from "vitest";
import buckyRaw from "../../../fixtures/vendor-http/buckydrop.json?raw";
import cjRaw from "../../../fixtures/vendor-http/cj.json?raw";
import { md5Hex } from "../fulfillment/adapters/http";

// Stand-in vendor servers (AQ-03). The adapters call a base URL taken from configuration; these replace
// `fetch` for that base URL only, replay the recorded fixtures in fixtures/vendor-http, and remember what
// they were asked, so a test can check what was sent. Any other outside request is an error.

const cjFixture = JSON.parse(cjRaw) as Record<string, any>;
const buckyFixture = JSON.parse(buckyRaw) as Record<string, any>;

export const CJ_BASE = "http://cj.stand-in.test:12201/api2.0/v1";
export const BD_BASE = "http://buckydrop.stand-in.test:12202";
export const BD_CODE = "demo-app-code";
export const BD_SECRET = "demo-app-secret";

export interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Headers;
  body: any;
  rawBody: string;
}

const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
const fill = <T>(value: T, vars: Record<string, string>): T => JSON.parse(JSON.stringify(value).replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m));

export class CjStandIn {
  calls: Call[] = [];
  /** Orders by our `orderNumber`; the status can be changed by a test. */
  orders = new Map<string, { orderId: string; orderStatus: string; detail: Record<string, unknown> }>();
  tokensIssued = 0;
  refreshes = 0;
  /** Set to make the next authenticated call answer "authentication failed" once. */
  failAuthOnce = false;
  busyOnce = false;
  private seq = 7000;

  handle = async (request: Request): Promise<Response | null> => {
    const url = new URL(request.url);
    if (!request.url.startsWith(CJ_BASE)) return null;
    const rawBody = request.method === "POST" ? await request.text() : "";
    const path = url.pathname.replace("/api2.0/v1", "");
    const call: Call = { method: request.method, path, query: url.searchParams, headers: request.headers, body: rawBody ? JSON.parse(rawBody) : undefined, rawBody };
    this.calls.push(call);

    if (path === "/authentication/getAccessToken") {
      this.tokensIssued += 1;
      return json(cjFixture.getAccessToken);
    }
    if (path === "/authentication/refreshAccessToken") {
      this.refreshes += 1;
      return json(cjFixture.refreshAccessToken);
    }
    const token = request.headers.get("CJ-Access-Token");
    if (!token || this.failAuthOnce) {
      this.failAuthOnce = false;
      return json(cjFixture.authFailed);
    }
    if (this.busyOnce) {
      this.busyOnce = false;
      return json(cjFixture.systemBusy);
    }
    if (path === "/shopping/order/createOrderV2") {
      const existing = this.orders.get(call.body.orderNumber);
      if (existing) return json(cjFixture.paramError);
      if (!call.body.shippingZip) return json(cjFixture.paramError);
      this.seq += 1;
      const orderId = `CJ-ORDER-${this.seq}`;
      this.orders.set(call.body.orderNumber, { orderId, orderStatus: call.body.payType === 3 ? "UNPAID" : "UNSHIPPED", detail: {} });
      return json({ ...cjFixture.createOrderV2, data: { ...cjFixture.createOrderV2.data, orderId, orderNumber: call.body.orderNumber, shipmentOrderId: `CJ-SHIP-${this.seq}` } });
    }
    if (path === "/shopping/pay/payBalanceV2") {
      const order = [...this.orders.values()].find((o) => call.body.shipmentOrderId === o.orderId.replace("ORDER", "SHIP"));
      if (!order) return json(cjFixture.paramError);
      order.orderStatus = "UNSHIPPED";
      return json(cjFixture.payBalanceV2);
    }
    if (path === "/shopping/order/getOrderDetail") {
      const key = url.searchParams.get("orderId") ?? "";
      const order = this.orders.get(key) ?? [...this.orders.values()].find((o) => o.orderId === key);
      if (!order) return json(cjFixture.orderNotFound);
      const byStatus = (cjFixture.detailByStatus as Record<string, object>)[order.orderStatus] ?? {};
      const number = [...this.orders.entries()].find(([, o]) => o === order)![0];
      return json({ code: 200, result: true, message: "Success", data: { orderId: order.orderId, orderNum: number, orderAmount: 8.15, productAmount: 6.4, ...byStatus, ...order.detail } });
    }
    return new Response("unexpected CJ path", { status: 404 });
  };

  setStatus(orderId: string, status: string) {
    for (const order of this.orders.values()) if (order.orderId === orderId) order.orderStatus = status;
  }
  paid() {
    return this.calls.filter((c) => c.path === "/shopping/pay/payBalanceV2").length;
  }
  created() {
    return this.calls.filter((c) => c.path === "/shopping/order/createOrderV2").length;
  }
}

export class BuckyStandIn {
  calls: Call[] = [];
  /** Orders by partnerOrderNo. `stage` is what `detail` shows. */
  orders = new Map<string, "created" | "ordered" | "shipped" | "cancelled">();
  deliveredTrace = false;
  /** An answer to give for the next create call instead of the usual one (a fixture name). */
  nextCreate: string | null = null;
  signaturesChecked = 0;

  handle = async (request: Request): Promise<Response | null> => {
    const url = new URL(request.url);
    if (!request.url.startsWith(BD_BASE)) return null;
    const rawBody = await request.text();
    const call: Call = { method: request.method, path: url.pathname, query: url.searchParams, headers: request.headers, body: rawBody ? JSON.parse(rawBody) : undefined, rawBody };
    this.calls.push(call);

    // Every call must carry appCode, a fresh timestamp and MD5(appCode + body + timestamp + appSecret).
    const timestamp = url.searchParams.get("timestamp") ?? "";
    const expected = await md5Hex(`${url.searchParams.get("appCode")}${rawBody}${timestamp}${BD_SECRET}`);
    this.signaturesChecked += 1;
    if (url.searchParams.get("appCode") !== BD_CODE || url.searchParams.get("sign") !== expected || Math.abs(Date.now() - Number(timestamp)) > 5 * 60_000) return json(buckyFixture.badSign);

    const ref = call.body?.partnerOrderNo as string | undefined;
    const vars = { partnerOrderNo: ref ?? "" };
    if (url.pathname.endsWith("/shop-order/create")) {
      if (this.nextCreate) {
        const answer = buckyFixture[this.nextCreate];
        this.nextCreate = null;
        return json(answer);
      }
      if (this.orders.has(ref!)) return json(buckyFixture.alreadyCreated);
      this.orders.set(ref!, "created");
      return json(fill(buckyFixture.createOk, vars));
    }
    if (url.pathname.endsWith("/order/detail")) {
      const stage = this.orders.get(ref!);
      if (!stage) return json(buckyFixture.detailNotFound);
      const key = { created: "detailCreated", ordered: "detailOrdered", shipped: "detailShipped", cancelled: "detailCancelled" }[stage] as string;
      return json(fill(buckyFixture[key], vars));
    }
    if (url.pathname.endsWith("/logistics/query-info")) return json(this.deliveredTrace ? buckyFixture.trackingDelivered : buckyFixture.trackingInTransit);
    if (url.pathname.endsWith("/shop-order/cancel")) {
      if (this.orders.get(ref!) === "created") {
        this.orders.set(ref!, "cancelled");
        return json(buckyFixture.cancelOk);
      }
      return json(buckyFixture.cancelRefused);
    }
    return new Response("unexpected BuckyDrop path", { status: 404 });
  };

  created() {
    return this.calls.filter((c) => c.path.endsWith("/shop-order/create")).length;
  }

  /** A webhook as BuckyDrop sends it: appCode, timestamp and sign in the URL, signed over the raw body. */
  async webhook(body: unknown, options: { secret?: string } = {}): Promise<Request> {
    const raw = JSON.stringify(fill(body, {}));
    const timestamp = String(Date.now());
    const sign = await md5Hex(`${BD_CODE}${raw}${timestamp}${options.secret ?? BD_SECRET}`);
    return new Request(`https://store.example.test/api/webhooks/buckydrop?appCode=${BD_CODE}&timestamp=${timestamp}&sign=${sign}`, { method: "POST", headers: { "content-type": "application/json" }, body: raw });
  }
}

/** Replaces `fetch` so the two vendor base URLs reach the stand-ins and nothing else goes out. */
export function installVendorStandIns() {
  const cj = new CjStandIn();
  const bucky = new BuckyStandIn();
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input instanceof URL ? input.href : input, init);
    const answer = (await cj.handle(request.clone())) ?? (await bucky.handle(request.clone()));
    if (!answer) throw new Error(`unexpected outside request: ${request.url}`);
    return answer;
  });
  return { cj, bucky, restore: () => vi.unstubAllGlobals() };
}

export const standInEnv = (extra: Record<string, unknown> = {}) => ({ CJ_API_KEY: "demo-cj-key", CJ_API_BASE: CJ_BASE, BUCKYDROP_APP_CODE: BD_CODE, BUCKYDROP_APP_SECRET: BD_SECRET, BUCKYDROP_API_BASE: BD_BASE, ...extra });
export { fill };
