import { DAY_MS } from "../../shared/orders/policy.ts";
import { describeEvent } from "../../shared/orders/timeline.ts";
import type { ScenarioRun } from "./run";

// The readable timeline for a scenario, in Markdown. `npm run simulate -- <scenario>` prints it and the
// files under .docs/scenarios are snapshots of it, so a change in what the workflow does shows up as a diff.

function day(orderedAt: string, at: string): string {
  const days = (Date.parse(at) - Date.parse(orderedAt)) / DAY_MS;
  return `Day ${days.toFixed(1)}`;
}

export function renderTimeline(run: ScenarioRun): string {
  const { scenario, events, orderedAt } = run;
  const lines: string[] = [];
  lines.push(`# Scenario: ${scenario.name}`, "", `**${scenario.title}**`, "", scenario.summary, "");
  lines.push("## What the shopper bought", "");
  for (const l of scenario.lines) lines.push(`- ${l.quantity} x ${l.sku}`);
  lines.push("", `Order ${run.orderNumber} is placed on ${orderedAt.slice(0, 10)}. Days below count from then.`, "");
  lines.push("## Timeline", "", "| When | Who | What |", "| --- | --- | --- |");
  for (const e of events) {
    const who = e.actorId ? `${e.actorKind} (${e.actorId})` : e.actorKind;
    lines.push(`| ${day(orderedAt, e.occurredAt)} | ${who} | ${describeEvent(e).replace(/\|/g, "\\|")} |`);
  }
  lines.push("", "## Customer emails", "");
  if (run.emails.length === 0) lines.push("None.");
  for (const [i, m] of run.emails.entries()) lines.push(`${i + 1}. ${m.subject}`);
  lines.push("", "## Result", "", `- Final status: **${run.finalStatus}**`);
  for (const f of run.fulfillments) {
    lines.push(`- ${f.sku}: ${f.vendor}, ${f.status}${f.trackingNumber ? `, ${f.carrier} ${f.trackingNumber}` : ""}`);
  }
  if (run.tasks.length === 0) lines.push("- Operator tasks: none");
  for (const t of run.tasks) lines.push(`- Operator task (${t.status}): ${t.title}`);
  return `${lines.join("\n")}\n`;
}
