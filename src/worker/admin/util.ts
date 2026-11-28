import type { Context } from "hono";

// List calls from the admin screens: ?page=1&perPage=25&sort=createdAt&order=DESC&filter={"status":"open"}.
// Answers are { data: [...], total }.

export interface ListParams {
  page: number;
  perPage: number;
  sort: string;
  order: "ASC" | "DESC";
  filter: Record<string, unknown>;
}

export function listParams(c: Context): ListParams {
  const q = c.req.query();
  const page = Math.max(1, Number.parseInt(q.page ?? "1", 10) || 1);
  const perPage = Math.min(100, Math.max(1, Number.parseInt(q.perPage ?? "25", 10) || 25));
  let filter: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(q.filter ?? "{}");
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) filter = parsed as Record<string, unknown>;
  } catch {
    // An unreadable filter is no filter.
  }
  return { page, perPage, sort: q.sort ?? "", order: q.order?.toUpperCase() === "ASC" ? "ASC" : "DESC", filter };
}

/** A sort column from a fixed list; anything else falls back to the default. Never user text in SQL. */
export function sortColumn(requested: string, allowed: Record<string, string>, fallback: string): string {
  return allowed[requested] ?? fallback;
}

export function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

export function likeTerm(value: string): string {
  return `%${value.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

export function parseJsonObject(raw: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(raw);
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function zodIssues(error: { issues: { path: PropertyKey[]; message: string }[] }): { path: string; message: string }[] {
  return error.issues.map((i) => ({ path: i.path.map(String).join("."), message: i.message }));
}
