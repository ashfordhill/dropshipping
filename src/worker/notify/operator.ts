import { loadBrand } from "../orders/create";
import type { OrderRow } from "../orders/lifecycle";
import { orderOrigin } from "../orders/lifecycle";
import { emailSenderFor } from "./email";

// Operator notifications: when a task opens, the operator hears about it by email (to OPERATOR_EMAIL) and,
// when the OPERATOR_WEBHOOK_URL secret is set, by a call to that URL. The URL is the configured base, so a
// test can point it at a stand-in (AQ-03). Nothing personal about the customer is sent: the order number,
// what the task is, and a link into the admin.

export interface TaskNotice {
  id: string;
  kind: string;
  title: string;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export async function notifyOperator(env: Env, order: OrderRow, task: TaskNotice): Promise<void> {
  const to = env.OPERATOR_EMAIL?.trim();
  const hook = env.OPERATOR_WEBHOOK_URL?.trim();
  if (!to && !hook) return;
  const origin = await orderOrigin(env.DB, order);
  const link = origin ? `${origin}/admin/#/tasks/${encodeURIComponent(task.id)}/show` : "";
  const headline = `Task for ${order.number}: ${task.title}`;

  const failures: string[] = [];
  if (to) {
    try {
      const brand = await loadBrand(env.DB, order.brandSlug);
      const text = [headline, "", link ? `Open it in the admin: ${link}` : "Open the task inbox in the admin.", ""].join("\n");
      const html = `<p>${escapeHtml(headline)}</p>${link ? `<p><a href="${escapeHtml(link)}">Open it in the admin</a></p>` : ""}`;
      await emailSenderFor(env).send({ brandSlug: order.brandSlug, fromName: brand?.name ?? "Store", to, subject: `[Task] ${order.number}: ${task.title}`, text, html });
    } catch (error) {
      failures.push(`email: ${String(error)}`);
    }
  }
  if (hook) {
    try {
      const response = await fetch(hook, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: link ? `${headline}\n${link}` : headline, content: link ? `${headline}\n${link}` : headline, order: order.number, task: { id: task.id, kind: task.kind, title: task.title }, url: link }),
      });
      if (!response.ok) failures.push(`webhook answered ${response.status}`);
    } catch (error) {
      failures.push(`webhook: ${String(error)}`);
    }
  }
  if (failures.length > 0) throw new Error(failures.join("; "));
}
