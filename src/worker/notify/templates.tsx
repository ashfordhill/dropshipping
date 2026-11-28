import { Body } from "@react-email/body";
import { Button } from "@react-email/button";
import { Container } from "@react-email/container";
import { Heading } from "@react-email/heading";
import { Hr } from "@react-email/hr";
import { Html } from "@react-email/html";
import { Link } from "@react-email/link";
import { render } from "@react-email/render";
import { Section } from "@react-email/section";
import { Text } from "@react-email/text";
import type { ReactNode } from "react";
import type { BrandConfig } from "../../shared/brand/schema.ts";
import { formatMoney } from "../../shared/money.ts";
import type { OutgoingEmail } from "./email";

// BT-04, OF-06: customer emails in the active brand's name, colors and fonts. Each template is a React
// Email component; `render` makes the HTML and the plain-text part from the same tree.

export interface EmailOrder {
  number: string;
  email: string;
  customerName: string;
  currency: string;
  subtotalCents: number;
  shippingCents: number;
  discountCents: number;
  totalCents: number;
  items: { title: string; variantTitle: string; quantity: number; unitPriceCents: number }[];
}

export type EmailKind = "confirmation" | "delay-notice" | "wait-confirmation" | "shipped" | "delivered" | "refund" | "issue-received" | "reshipment" | "issue-declined";

export type EmailContent =
  | { kind: "confirmation"; lookupUrl: string }
  | { kind: "delay-notice"; revisedShipBy: string; cancelUrl: string; lookupUrl: string }
  | { kind: "wait-confirmation"; revisedShipBy: string; keepUrl: string; cancelUrl: string; answerBy: string }
  | { kind: "shipped"; parcels: { carrier: string; trackingNumber: string; note?: string; items: string[] }[]; allShipped: boolean; lookupUrl: string }
  | { kind: "delivered"; lookupUrl: string }
  | { kind: "refund"; amountCents: number; reason: "customer-cancelled" | "could-not-fulfil" | "no-consent" | "issue" }
  | { kind: "issue-received"; lookupUrl: string }
  | { kind: "reshipment"; parcel?: { carrier: string; trackingNumber: string }; lookupUrl: string }
  | { kind: "issue-declined" };

/** "January 23, 2026". Dates are UTC calendar dates. */
export function longDate(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(iso));
}

function Layout({ brand, preview, title, children }: { brand: BrandConfig; preview: string; title: string; children: ReactNode }) {
  const { palette, fonts } = brand.theme;
  return (
    <Html lang="en">
      <title>{preview}</title>
      <Body style={{ margin: 0, backgroundColor: palette.background, color: palette.text, fontFamily: fonts.body }}>
        <Container style={{ maxWidth: 560, margin: "0 auto", padding: 24, backgroundColor: palette.surface }}>
          <Heading as="h1" style={{ margin: "0 0 16px", fontSize: 22, color: palette.primary, fontFamily: fonts.heading }}>
            {brand.name}
          </Heading>
          <Heading as="h2" style={{ margin: "0 0 12px", fontSize: 18, fontFamily: fonts.heading }}>
            {title}
          </Heading>
          {children}
          <Hr style={{ margin: "24px 0 12px", borderColor: palette.secondary }} />
          <Text style={{ margin: 0, fontSize: 12, color: palette.secondary }}>{brand.name}</Text>
        </Container>
      </Body>
    </Html>
  );
}

function Action({ brand, href, children }: { brand: BrandConfig; href: string; children: ReactNode }) {
  return (
    <Section style={{ margin: "16px 0" }}>
      <Button
        href={href}
        style={{ backgroundColor: brand.checkout.buttonColor, color: "#ffffff", padding: "12px 20px", borderRadius: brand.theme.cornerRadius, fontWeight: 700, textDecoration: "none", display: "inline-block" }}
      >
        {children}
      </Button>
    </Section>
  );
}

const p = { margin: "0 0 12px", fontSize: 15, lineHeight: "22px" } as const;

function Money({ order, cents }: { order: EmailOrder; cents: number }) {
  return <>{formatMoney(cents, order.currency)}</>;
}

function Body_({ brand, order, content }: { brand: BrandConfig; order: EmailOrder; content: EmailContent }) {
  const link = { color: brand.theme.palette.primary } as const;
  switch (content.kind) {
    case "confirmation":
      return (
        <>
          <Text style={p}>Hi {order.customerName},</Text>
          <Text style={p}>
            Thank you for your order from {brand.name}. Your order number is <strong>{order.number}</strong>.
          </Text>
          {order.items.map((i) => (
            <Text key={`${i.title}-${i.variantTitle}`} style={{ ...p, margin: "0 0 4px" }}>
              {i.quantity} x {i.title}
              {i.variantTitle ? ` (${i.variantTitle})` : ""}: <Money order={order} cents={i.unitPriceCents * i.quantity} />
            </Text>
          ))}
          <Text style={{ ...p, marginTop: 12, marginBottom: 4 }}>
            Items: <Money order={order} cents={order.subtotalCents} />
          </Text>
          <Text style={{ ...p, margin: "0 0 4px" }}>
            Shipping: <Money order={order} cents={order.shippingCents} />
          </Text>
          {order.discountCents > 0 ? (
            <Text style={{ ...p, margin: "0 0 4px" }}>
              Discount: -<Money order={order} cents={order.discountCents} />
            </Text>
          ) : null}
          <Text style={{ ...p, fontWeight: 700 }}>
            Total: <Money order={order} cents={order.totalCents} />
          </Text>
          <Text style={p}>
            To see its status, enter your order number and this email address on the{" "}
            <Link href={content.lookupUrl} style={link}>
              order status page
            </Link>
            .
          </Text>
        </>
      );
    case "delay-notice":
      return (
        <>
          <Text style={p}>Hi {order.customerName},</Text>
          <Text style={p}>
            We are sorry: order {order.number} will not ship on time. Our new expected ship date is <strong>{longDate(content.revisedShipBy)}</strong>.
          </Text>
          <Text style={p}>If that date is fine with you, you do not need to do anything. Your order stays open and we will email you when it ships.</Text>
          <Text style={p}>If you would rather not wait, you can cancel and we will refund you in full, at no cost to you.</Text>
          <Action brand={brand} href={content.cancelUrl}>
            Cancel and get a full refund
          </Action>
          <Text style={p}>
            You can also check the order any time on the{" "}
            <Link href={content.lookupUrl} style={link}>
              order status page
            </Link>
            .
          </Text>
        </>
      );
    case "wait-confirmation":
      return (
        <>
          <Text style={p}>Hi {order.customerName},</Text>
          <Text style={p}>
            Order {order.number} has been delayed again. Our new expected ship date is <strong>{longDate(content.revisedShipBy)}</strong>.
          </Text>
          <Text style={p}>
            Because this is a second delay, we need you to tell us whether you still want to wait. If we have not heard from you by <strong>{longDate(content.answerBy)}</strong>, we will cancel the order and refund you in full.
          </Text>
          <Action brand={brand} href={content.keepUrl}>
            Yes, keep my order
          </Action>
          <Text style={p}>
            Prefer a refund?{" "}
            <Link href={content.cancelUrl} style={link}>
              Cancel and get a full refund
            </Link>
            .
          </Text>
        </>
      );
    case "shipped":
      return (
        <>
          <Text style={p}>Hi {order.customerName},</Text>
          <Text style={p}>
            {content.allShipped ? `Your order ${order.number} is on its way.` : `Part of your order ${order.number} is on its way. The rest will follow in a separate parcel.`}
          </Text>
          {content.parcels.map((parcel) => (
            <Section key={parcel.trackingNumber} style={{ margin: "0 0 12px" }}>
              <Text style={{ ...p, margin: 0, fontWeight: 700 }}>
                {parcel.carrier}: {parcel.trackingNumber}
              </Text>
              <Text style={{ ...p, margin: 0 }}>{parcel.items.join(", ")}</Text>
              {parcel.note ? <Text style={{ ...p, margin: 0 }}>Note: {parcel.note}</Text> : null}
            </Section>
          ))}
          <Text style={p}>
            Follow it on the{" "}
            <Link href={content.lookupUrl} style={link}>
              order status page
            </Link>
            .
          </Text>
        </>
      );
    case "delivered":
      return (
        <>
          <Text style={p}>Hi {order.customerName},</Text>
          <Text style={p}>Your order {order.number} has been delivered. We hope you enjoy it.</Text>
          <Text style={p}>
            Something not right? Reply to this email or visit the{" "}
            <Link href={content.lookupUrl} style={link}>
              order status page
            </Link>
            .
          </Text>
        </>
      );
    case "refund":
      return (
        <>
          <Text style={p}>Hi {order.customerName},</Text>
          <Text style={p}>
            {content.reason === "customer-cancelled"
              ? `As you asked, we have cancelled order ${order.number}.`
              : content.reason === "issue"
                ? `Thank you for telling us about the problem with order ${order.number}. We are sorry about it.`
              : content.reason === "no-consent"
                ? `Order ${order.number} was delayed again and we did not hear from you, so we have cancelled it as we said we would.`
                : `We could not get order ${order.number} ready to ship in time, so we have cancelled it.`}
          </Text>
          <Text style={p}>
            We have refunded <strong>{formatMoney(content.amountCents, order.currency)}</strong> to your original payment method. Your bank may take 5 to 10 business days to show it.
          </Text>
        </>
      );
    case "issue-received":
      return (
        <>
          <Text style={p}>Hi {order.customerName},</Text>
          <Text style={p}>Thank you for telling us about the problem with order {order.number}. We have your report and a person will look at it. We will email you with what we can do: a refund, a partial refund or a replacement.</Text>
          <Text style={p}>
            You can check the order any time on the{" "}
            <Link href={content.lookupUrl} style={link}>
              order status page
            </Link>
            .
          </Text>
        </>
      );
    case "reshipment":
      return (
        <>
          <Text style={p}>Hi {order.customerName},</Text>
          <Text style={p}>We are sorry about the problem with order {order.number}. We are sending you a replacement at no cost to you.</Text>
          {content.parcel ? (
            <Text style={{ ...p, fontWeight: 700 }}>
              {content.parcel.carrier}: {content.parcel.trackingNumber}
            </Text>
          ) : (
            <Text style={p}>We will email you its tracking as soon as we have it.</Text>
          )}
          <Text style={p}>
            Follow it on the{" "}
            <Link href={content.lookupUrl} style={link}>
              order status page
            </Link>
            .
          </Text>
        </>
      );
    case "issue-declined":
      return (
        <>
          <Text style={p}>Hi {order.customerName},</Text>
          <Text style={p}>Thank you for telling us about order {order.number}. We looked at your report and we are not able to offer a refund or a replacement for it.</Text>
          <Text style={p}>If you think we have got this wrong, please reply to this email or use the contact form on our site, and quote your order number.</Text>
        </>
      );
  }
}

const TITLES: Record<EmailKind, string> = {
  confirmation: "Thank you for your order",
  "delay-notice": "Your order is delayed",
  "wait-confirmation": "Do you still want to wait?",
  shipped: "Your order has shipped",
  delivered: "Your order was delivered",
  refund: "Your order was refunded",
  "issue-received": "We have your report",
  reshipment: "A replacement is on its way",
  "issue-declined": "About your report",
};

function subjectFor(brand: BrandConfig, order: EmailOrder, kind: EmailKind): string {
  switch (kind) {
    case "confirmation":
      return `Your ${brand.name} order ${order.number}`;
    case "delay-notice":
      return `Delay on your ${brand.name} order ${order.number}`;
    case "wait-confirmation":
      return `Please confirm: still want to wait for order ${order.number}?`;
    case "shipped":
      return `Your ${brand.name} order ${order.number} has shipped`;
    case "delivered":
      return `Your ${brand.name} order ${order.number} was delivered`;
    case "refund":
      return `Refund for your ${brand.name} order ${order.number}`;
    case "issue-received":
      return `We have your report about order ${order.number}`;
    case "reshipment":
      return `A replacement for your ${brand.name} order ${order.number}`;
    case "issue-declined":
      return `About your report on order ${order.number}`;
  }
}

export async function renderEmail(brand: BrandConfig, order: EmailOrder, content: EmailContent): Promise<OutgoingEmail> {
  const subject = subjectFor(brand, order, content.kind);
  const tree = (
    <Layout brand={brand} preview={subject} title={TITLES[content.kind]}>
      <Body_ brand={brand} order={order} content={content} />
    </Layout>
  );
  const [html, text] = await Promise.all([render(tree), render(tree, { plainText: true })]);
  return { brandSlug: brand.slug, fromName: brand.name, to: order.email, subject, text, html };
}
