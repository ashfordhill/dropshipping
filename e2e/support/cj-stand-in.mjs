// A stand-in for the CJdropshipping API, for the end-to-end run (AQ-03). The local Worker is pointed at it with
// CJ_API_BASE. It makes up its answers, remembers the orders it was given, and answers GET /__state with each order's status
// (UNPAID until paid), so a test can check that nothing was paid before the operator approved. Never started by anything
// but playwright.config.ts.
import { createServer } from "node:http";

const PORT = Number(process.env.CJ_STAND_IN_PORT ?? 8790);
const orders = new Map();
let seq = 8000;
let paid = 0;

const reply = (res, value) => {
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify(value));
};
const envelope = (data) => ({ code: 200, result: true, message: "Success", data, requestId: "e2e" });
const fail = (code, message) => ({ code, result: false, message, data: null, requestId: "e2e" });

createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
  const path = url.pathname.replace("/api2.0/v1", "");

  if (path === "/__health") return reply(res, { ok: true });
  if (path === "/__state") return reply(res, { orders: orders.size, paid, byNumber: Object.fromEntries([...orders].map(([number, o]) => [number, o.status])) });
  if (path === "/authentication/getAccessToken" || path === "/authentication/refreshAccessToken") {
    return reply(res, envelope({ openId: 1, accessToken: "e2e-access", accessTokenExpiryDate: "2099-01-01T00:00:00+08:00", refreshToken: "e2e-refresh", refreshTokenExpiryDate: "2099-06-01T00:00:00+08:00", createDate: "2098-07-01T00:00:00+08:00" }));
  }
  if (req.headers["cj-access-token"] !== "e2e-access") return reply(res, fail(1600001, "Authentication failed"));
  if (path === "/shopping/order/getOrderDetail") {
    const order = orders.get(url.searchParams.get("orderId"));
    return reply(res, order ? envelope({ orderId: order.orderId, orderAmount: 8.15, orderStatus: order.status }) : fail(1600300, "Order not found"));
  }
  if (path === "/shopping/order/createOrderV2") {
    seq += 1;
    orders.set(body.orderNumber, { orderId: `CJ-E2E-${seq}`, shipmentOrderId: `CJ-E2E-SHIP-${seq}`, status: "UNPAID" });
    const o = orders.get(body.orderNumber);
    return reply(res, envelope({ orderId: o.orderId, shipmentOrderId: o.shipmentOrderId, orderAmount: "8.15", productAmount: "6.40", orderStatus: "CREATED" }));
  }
  if (path === "/shopping/pay/payBalanceV2") {
    const order = [...orders.values()].find((o) => o.shipmentOrderId === body.shipmentOrderId);
    if (!order) return reply(res, fail(1600100, "Param error"));
    order.status = "UNSHIPPED";
    paid += 1;
    return reply(res, envelope(null));
  }
  res.writeHead(404).end();
}).listen(PORT, "127.0.0.1");
