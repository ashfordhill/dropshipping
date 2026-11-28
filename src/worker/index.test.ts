import { env, exports } from "cloudflare:workers";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createDb } from "../db/client";
import app, { OrderWorkflow } from "./index";

describe("worker", () => {
  it("responds to GET /api/health", async () => {
    const response = await exports.default.fetch("http://example.com/api/health");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ ok: true });
  });

  it("hands non-API paths to the asset binding", async () => {
    const assets = { fetch: async () => new Response("asset", { headers: { "content-type": "text/plain" } }) };
    const response = await app.fetch(new Request("http://example.com/favicon.svg"), { ...env, ASSETS: assets as unknown as Fetcher });
    expect(await response.text()).toBe("asset");
  });

  it("serves a page whole to a browser that revalidates it, instead of failing on the asset's 304", async () => {
    // The real assets binding answers a conditional request with a 304 whose headers cannot be changed.
    // The Worker must not pass the condition on: the page it builds depends on the brand, not just the file.
    const seen: Headers[] = [];
    const assets = {
      fetch: async (request: Request) => {
        seen.push(request.headers);
        if (request.headers.has("if-none-match")) return Response.json(null, { status: 304 });
        return new Response("<!doctype html><html><head><title>Shell</title></head><body></body></html>", { headers: { "content-type": "text/html", etag: '"abc"' } });
      },
    };
    const response = await app.fetch(new Request("http://example.com/orders/lookup", { headers: { "if-none-match": '"abc"', "if-modified-since": "Mon, 01 Jan 2026 00:00:00 GMT" } }), { ...env, ASSETS: assets as unknown as Fetcher });
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("<title>");
    expect(seen[0]!.has("if-none-match")).toBe(false);
    expect(seen[0]!.has("if-modified-since")).toBe(false);
  });

  it("queries D1 through Drizzle", async () => {
    const row = await createDb(env.DB).get<{ ok: number }>(sql`select 1 as ok`);
    expect(row).toEqual({ ok: 1 });
  });

  it("exposes the media, workflow, and email bindings", () => {
    expect(env.MEDIA).toBeTruthy();
    expect(env.ORDER_WORKFLOW).toBeTruthy();
    expect(env.EMAIL).toBeTruthy();
    expect(OrderWorkflow).toBeTruthy();
  });
});
