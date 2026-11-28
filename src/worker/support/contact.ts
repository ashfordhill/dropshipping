import { createDb } from "../../db/client";
import { contactMessages } from "../../db/schema";
import { emailSenderFor } from "../notify/email";

// Slice 10: a message from the contact form. It is stored, and the operator is told by email (OPERATOR_EMAIL)
// and, if the secret is set, by the operator webhook. The webhook gets no personal details: the customer's
// name, address and message are only in the stored row and the email to the operator.

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export interface ContactInput {
  brandSlug: string;
  brandName: string;
  name: string;
  email: string;
  orderNumber?: string | undefined;
  message: string;
  origin: string;
}

export async function saveContactMessage(env: Env, input: ContactInput): Promise<string> {
  const id = crypto.randomUUID();
  await createDb(env.DB).insert(contactMessages).values({
    id,
    brandSlug: input.brandSlug,
    name: input.name,
    email: input.email,
    orderNumber: input.orderNumber?.trim() ? input.orderNumber.trim().toUpperCase() : null,
    message: input.message,
    createdAt: new Date().toISOString(),
  });
  try {
    await notifyContact(env, input, id);
  } catch (error) {
    // The message is saved either way; telling the operator is best effort.
    console.error("contact notification failed", { message: id, error: String(error) });
  }
  return id;
}

async function notifyContact(env: Env, input: ContactInput, id: string): Promise<void> {
  const to = env.OPERATOR_EMAIL?.trim();
  const hook = env.OPERATOR_WEBHOOK_URL?.trim();
  if (!to && !hook) return;
  const link = `${input.origin}/admin/#/messages/${encodeURIComponent(id)}/show`;
  const failures: string[] = [];
  if (to) {
    try {
      const lines = [`New contact message for ${input.brandName}`, "", `From: ${input.name} <${input.email}>`, ...(input.orderNumber ? [`Order: ${input.orderNumber}`] : []), "", input.message, "", `In the admin: ${link}`];
      const html = `<p>New contact message for ${escapeHtml(input.brandName)}</p><p>From: ${escapeHtml(input.name)} &lt;${escapeHtml(input.email)}&gt;${input.orderNumber ? `<br>Order: ${escapeHtml(input.orderNumber)}` : ""}</p><p style="white-space:pre-wrap">${escapeHtml(input.message)}</p><p><a href="${escapeHtml(link)}">Open it in the admin</a></p>`;
      await emailSenderFor(env).send({ brandSlug: input.brandSlug, fromName: input.brandName, to, subject: `[Contact] ${input.brandName}: message from ${input.name}`, text: lines.join("\n"), html });
    } catch (error) {
      failures.push(`email: ${String(error)}`);
    }
  }
  if (hook) {
    try {
      const text = `New contact message for ${input.brandName}\n${link}`;
      const response = await fetch(hook, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, content: text, kind: "contact_message", brand: input.brandSlug, url: link }) });
      if (!response.ok) failures.push(`webhook answered ${response.status}`);
    } catch (error) {
      failures.push(`webhook: ${String(error)}`);
    }
  }
  if (failures.length > 0) throw new Error(failures.join("; "));
}
