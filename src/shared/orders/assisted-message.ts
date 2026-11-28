// OF-03, OF-04: the order message an operator sends to a vendor reached by hand. A person copies it into
// WeChat, WhatsApp, an email, or the vendor's website and places the order; nothing here talks to a vendor.
// Every message asks for neutral packaging and no price slip, so the parcel never carries another seller's
// name (BUILD_PLAN Section 1, "Brand integrity"). Pure functions, so the Worker and the tests share them.

export const ASSISTED_CHANNELS = ["wechat", "whatsapp", "email", "web"] as const;
export type AssistedChannel = (typeof ASSISTED_CHANNELS)[number];

export function isAssistedChannel(value: unknown): value is AssistedChannel {
  return typeof value === "string" && (ASSISTED_CHANNELS as readonly string[]).includes(value);
}

export interface AssistedOrderFacts {
  orderNumber: string;
  vendorName: string;
  sku: string;
  vendorSku: string;
  title: string;
  variantTitle: string;
  quantity: number;
  shipTo: { name: string; line1: string; line2?: string; city: string; state: string; postalCode: string; country: string };
}

export interface AssistedMessage {
  channel: AssistedChannel;
  /** For email and web only: a subject line or page title in each language. */
  subject?: { zh: string; en: string };
  zh: string;
  en: string;
}

function addressLines(a: AssistedOrderFacts["shipTo"]): string[] {
  return [a.name, a.line1, ...(a.line2 ? [a.line2] : []), `${a.city}, ${a.state} ${a.postalCode}`, a.country];
}

function itemLine(f: AssistedOrderFacts, lang: "zh" | "en"): string {
  const variant = f.variantTitle ? ` / ${f.variantTitle}` : "";
  const code = f.vendorSku ? f.vendorSku : f.sku;
  return lang === "zh" ? `${f.title}${variant}（货号 ${code}），数量 ${f.quantity}` : `${f.title}${variant} (item code ${code}), quantity ${f.quantity}`;
}

const ASK_ZH = ["请使用中性包装：外箱和包裹内不要放价格单、发票或其他店铺的标识。", "请走 DDP（关税预付）物流，并在发货后提供运单号。", "请先确认库存和含运费的总价，再发货。"];
const ASK_EN = ["Please pack neutrally: no price slip, invoice, or any other shop's branding in or on the parcel.", "Please ship DDP (duties paid) and send the tracking number once shipped.", "Please confirm stock and the total including shipping before you ship."];

export function renderAssistedMessage(channel: AssistedChannel, facts: AssistedOrderFacts): AssistedMessage {
  const address = addressLines(facts.shipTo);
  const ref = facts.orderNumber;
  switch (channel) {
    case "wechat":
    case "whatsapp": {
      // Chat messages are short; one block per language.
      const zh = [`您好！我想下一个订单（参考号 ${ref}）：`, itemLine(facts, "zh"), "收货地址：", ...address, ...ASK_ZH].join("\n");
      const en = [`Hello! I would like to place an order (reference ${ref}):`, itemLine(facts, "en"), "Ship to:", ...address, ...ASK_EN].join("\n");
      return { channel, zh, en };
    }
    case "email": {
      const zh = [`${facts.vendorName} 您好，`, "", `我想下单（参考号 ${ref}）：`, `- ${itemLine(facts, "zh")}`, "", "收货地址：", ...address, "", ...ASK_ZH.map((l) => `- ${l}`), "", "谢谢！"].join("\n");
      const en = [`Hello ${facts.vendorName},`, "", `I would like to place an order (reference ${ref}):`, `- ${itemLine(facts, "en")}`, "", "Ship to:", ...address, "", ...ASK_EN.map((l) => `- ${l}`), "", "Thank you!"].join("\n");
      return { channel, subject: { zh: `订单 ${ref}`, en: `Order ${ref}` }, zh, en };
    }
    case "web": {
      // A checklist of what to type into the vendor's order form, in the order forms usually ask for it.
      const zh = [`在 ${facts.vendorName} 的网站下单（参考号 ${ref}）`, `商品：${itemLine(facts, "zh")}`, `收件人：${facts.shipTo.name}`, `地址：${address.slice(1).join("，")}`, "备注（订单留言）：", ...ASK_ZH].join("\n");
      const en = [`Place the order on ${facts.vendorName}'s website (reference ${ref})`, `Item: ${itemLine(facts, "en")}`, `Recipient: ${facts.shipTo.name}`, `Address: ${address.slice(1).join(", ")}`, "Order note:", ...ASK_EN].join("\n");
      return { channel, subject: { zh: `网站订单 ${ref}`, en: `Website order ${ref}` }, zh, en };
    }
  }
}
