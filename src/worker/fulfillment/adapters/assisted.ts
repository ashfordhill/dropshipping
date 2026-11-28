import { isAssistedChannel, renderAssistedMessage } from "../../../shared/orders/assisted-message.ts";
import { PLACE_BY_HAND_TASK_KIND, type PlaceOrderRequest, type PlaceOrderResult, type VendorAdapter } from "./types";

/**
 * OF-03, OF-04: for vendors reached by WeChat, WhatsApp, email or their own website. It never contacts the
 * vendor. It writes the order message in Chinese and English for the offer's channel and hands it to the
 * operator as a task; the operator places the order and records the vendor reference, the cost and how it
 * was paid, and later the tracking number. The offer's adapter config names the channel:
 * `{"channel":"wechat"}`.
 */
export class AssistedAdapter implements VendorAdapter {
  readonly kind = "assisted" as const;
  constructor(private readonly channel: "wechat" | "whatsapp" | "email" | "web") {}

  static fromConfig(config: Record<string, unknown>): AssistedAdapter {
    if (!isAssistedChannel(config.channel)) throw new Error(`An assisted offer needs a channel: wechat, whatsapp, email or web`);
    return new AssistedAdapter(config.channel);
  }

  placeOrder(req: PlaceOrderRequest): Promise<PlaceOrderResult> {
    const vendorName = req.offer.vendorName ?? "the vendor";
    const message = renderAssistedMessage(this.channel, {
      orderNumber: req.orderNumber,
      vendorName,
      sku: req.item.sku,
      vendorSku: req.item.vendorSku,
      title: req.item.title,
      variantTitle: req.item.variantTitle,
      quantity: req.item.quantity,
      shipTo: req.shipTo,
    });
    return Promise.resolve({
      status: "needs_operator",
      task: {
        kind: PLACE_BY_HAND_TASK_KIND,
        title: `Place ${req.item.quantity} × ${req.item.title} with ${vendorName} (${this.channel})`,
        detail: {
          channel: this.channel,
          vendorName,
          sku: req.item.sku,
          title: req.item.title,
          quantity: req.item.quantity,
          estimatedCostCents: req.offer.costCents,
          currency: req.offer.currency,
          message,
        },
      },
    });
  }
}
