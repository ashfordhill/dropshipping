import { createDb } from "../../db/client";
import { emailOutbox } from "../../db/schema";
import { overrideAllowed } from "../brand/resolve";

// Customer emails go through EmailSender. In development and test they land in an outbox table shown at
// /dev/outbox; anywhere else they go out through Cloudflare Email Sending. The brand-themed React Email
// templates are in templates.tsx.

export interface OutgoingEmail {
  brandSlug: string;
  /** Display name of the sender, the brand name. */
  fromName: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface EmailSender {
  send(message: OutgoingEmail): Promise<void>;
}

export class OutboxEmailSender implements EmailSender {
  constructor(private readonly database: D1Database) {}
  async send(message: OutgoingEmail): Promise<void> {
    await createDb(this.database)
      .insert(emailOutbox)
      .values({
        id: crypto.randomUUID(),
        brandSlug: message.brandSlug,
        toAddress: message.to,
        fromName: message.fromName,
        subject: message.subject,
        bodyText: message.text,
        bodyHtml: message.html,
        createdAt: new Date().toISOString(),
      });
  }
}

export class CloudflareEmailSender implements EmailSender {
  constructor(
    private readonly binding: SendEmail,
    private readonly from: string | undefined,
  ) {}
  async send(message: OutgoingEmail): Promise<void> {
    if (!this.from) throw new Error("EMAIL_FROM is not set");
    await this.binding.send({
      from: { name: message.fromName, email: this.from },
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
  }
}

export function emailSenderFor(env: Env): EmailSender {
  return overrideAllowed(env.APP_ENV) ? new OutboxEmailSender(env.DB) : new CloudflareEmailSender(env.EMAIL, env.EMAIL_FROM);
}
