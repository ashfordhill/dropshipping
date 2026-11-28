import type { DataProvider } from "react-admin";
import { HttpError } from "react-admin";

// The admin screens talk to /api/admin. The Cloudflare Access cookie rides along on same-origin requests.

export interface ServerIssue {
  path: string;
  message: string;
}

/** A server answer with a readable message and, for forms, errors keyed by field. */
export function toHttpError(status: number, body: any): HttpError {
  const issues: ServerIssue[] = Array.isArray(body?.issues) ? body.issues : [];
  const blockers: { field: string; message: string }[] = Array.isArray(body?.blockers) ? body.blockers : [];
  const errors: Record<string, unknown> = {};
  for (const issue of issues) setPath(errors, issue.path, issue.message);
  for (const blocker of blockers) setPath(errors, blocker.field, blocker.message);
  const detail = [...issues.map((i) => i.message), ...blockers.map((b) => b.message)].join(" ");
  const message = [typeof body?.message === "string" ? body.message : null, detail || null].filter(Boolean).join(" ") || `The server answered ${status}.`;
  return new HttpError(message, status, { ...body, errors });
}

function setPath(target: Record<string, unknown>, path: string, message: string): void {
  const keys = path === "" ? ["root"] : path.split(".");
  let cursor: any = target;
  keys.forEach((key, i) => {
    const last = i === keys.length - 1;
    const next = keys[i + 1];
    if (last) {
      cursor[key] = cursor[key] ?? message;
      return;
    }
    cursor[key] = cursor[key] ?? (next !== undefined && /^\d+$/.test(next) ? [] : {});
    cursor = cursor[key];
  });
}

export async function adminFetch<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const isForm = init.body instanceof FormData;
  const response = await fetch(`/api/admin${path}`, {
    ...init,
    headers: { ...(init.body && !isForm ? { "content-type": "application/json" } : {}), accept: "application/json", ...init.headers },
  });
  const text = await response.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!response.ok) throw toHttpError(response.status, body);
  return body as T;
}

const json = (data: unknown) => JSON.stringify(data);

export const dataProvider: DataProvider = {
  async getList(resource, params) {
    const { page, perPage } = params.pagination ?? { page: 1, perPage: 25 };
    const query = new URLSearchParams({ page: String(page), perPage: String(perPage), filter: json(params.filter ?? {}) });
    if (params.sort?.field) {
      query.set("sort", params.sort.field);
      query.set("order", params.sort.order);
    }
    const body = await adminFetch(`/${resource}?${query}`);
    return { data: body.data, total: body.total };
  },
  async getOne(resource, params) {
    return { data: (await adminFetch(`/${resource}/${encodeURIComponent(String(params.id))}`)).data };
  },
  async getMany(resource, params) {
    const rows = await Promise.all(params.ids.map((id) => adminFetch(`/${resource}/${encodeURIComponent(String(id))}`).then((b) => b.data).catch(() => null)));
    return { data: rows.filter((r) => r !== null) };
  },
  async getManyReference(resource, params) {
    const { page, perPage } = params.pagination;
    const query = new URLSearchParams({ page: String(page), perPage: String(perPage), filter: json({ ...params.filter, [params.target]: params.id }) });
    const body = await adminFetch(`/${resource}?${query}`);
    return { data: body.data, total: body.total };
  },
  async create(resource, params) {
    const body = await adminFetch(`/${resource}`, { method: "POST", body: json(params.data) });
    return { data: { ...body.data, id: body.data.id ?? params.data.id } };
  },
  async update(resource, params) {
    const body = await adminFetch(`/${resource}/${encodeURIComponent(String(params.id))}`, { method: "PUT", body: json(params.data) });
    return { data: { ...body.data, id: body.data.id ?? params.id } };
  },
  async delete(resource, params) {
    await adminFetch(`/${resource}/${encodeURIComponent(String(params.id))}`, { method: "DELETE" });
    return { data: { id: params.id } as any };
  },
  async updateMany() {
    throw new Error("Bulk edits are not available");
  },
  async deleteMany() {
    throw new Error("Bulk deletes are not available");
  },
};

/** Whole dollars and cents from a typed amount, or null when it is not an amount. */
export function dollarsToCents(text: string): number | null {
  const trimmed = text.trim().replace(/^\$/, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(trimmed)) return null;
  const [whole = "0", fraction = ""] = trimmed.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
