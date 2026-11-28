import { RETENTION_DAYS, REDACTED } from "../../shared/privacy/retention.ts";
import { issuePhotoKey } from "../../shared/support/schemas.ts";

// Slice 11: the personal data cleanup job (a daily cron trigger). It deletes or blanks personal data that has
// outlived its retention period (src/shared/privacy/retention.ts). It never touches order totals, items or the
// append-only event log, which the accounts and the order timeline need.

export interface CleanupSummary {
  contactMessages: number;
  issueReports: number;
  issuePhotos: number;
  finishedTasks: number;
  orders: number;
  outboxEmails: number;
}

function cutoff(now: Date, days: number): string {
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}

export async function cleanupPersonalData(env: Pick<Env, "DB" | "MEDIA">, now: Date = new Date()): Promise<CleanupSummary> {
  const db = env.DB;
  const changes = (result: D1Result) => result.meta.changes ?? 0;

  // Photos first: the report row is what names the file, so it goes only after its photo is gone. A photo that
  // fails to delete keeps its row, and the next run tries again.
  const oldReports = await db
    .prepare("SELECT id, photo_file FROM issue_reports WHERE status = 'resolved' AND resolved_at IS NOT NULL AND resolved_at < ?1")
    .bind(cutoff(now, RETENTION_DAYS.issueReport))
    .all<{ id: string; photo_file: string | null }>();
  let issuePhotos = 0;
  let issueReports = 0;
  for (const report of oldReports.results) {
    try {
      if (report.photo_file) {
        await env.MEDIA.delete(issuePhotoKey(report.id, report.photo_file));
        issuePhotos += 1;
      }
      issueReports += changes(await db.prepare("DELETE FROM issue_reports WHERE id = ?1").bind(report.id).run());
    } catch (error) {
      console.error("personal data cleanup: could not delete a report's photo", { report: report.id, error: String(error) });
    }
  }

  const contactMessages = changes(
    await db.prepare("DELETE FROM contact_messages WHERE created_at < ?1").bind(cutoff(now, RETENTION_DAYS.contactMessage)).run(),
  );
  // A finished task's detail and resolution hold the ship-to address, the order message or the dispute evidence.
  const finishedTasks = changes(
    await db
      .prepare(
        "UPDATE operator_tasks SET detail = '{}', resolution = '{}' WHERE status = 'done' AND resolved_at IS NOT NULL AND resolved_at < ?1 AND (detail <> '{}' OR resolution <> '{}')",
      )
      .bind(cutoff(now, RETENTION_DAYS.finishedTask))
      .run(),
  );
  const orders = changes(
    await db
      .prepare("UPDATE orders SET email = ?1, customer_name = ?1, shipping_address = '{}' WHERE created_at < ?2 AND email <> ?1")
      .bind(REDACTED, cutoff(now, RETENTION_DAYS.orderPersonalData))
      .run(),
  );
  const outboxEmails = changes(
    await db.prepare("DELETE FROM email_outbox WHERE created_at < ?1").bind(cutoff(now, RETENTION_DAYS.devOutbox)).run(),
  );
  return { contactMessages, issueReports, issuePhotos, finishedTasks, orders, outboxEmails };
}
