import { readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { Miniflare } from "miniflare";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { app, scheduled, type Bindings } from "../src/worker";

const migrationPath = fileURLToPath(new URL("../migrations/0001_telemetry.sql", import.meta.url));
const appPath = fileURLToPath(new URL("../public/app.js", import.meta.url));
const ogPath = fileURLToPath(new URL("../public/og.svg", import.meta.url));
const stylesPath = fileURLToPath(new URL("../public/styles.css", import.meta.url));
const wranglerPath = fileURLToPath(new URL("../wrangler.jsonc", import.meta.url));
const origin = "http://localhost";
const session = "a2d0e2f2-66fd-4fd4-8e87-b0ef67ad194a";

let miniflare: Miniflare;
let bindings: Bindings;

const apiHeaders = (overrides: Record<string, string> = {}) => ({
  "content-type": "application/json",
  origin,
  "x-hanrei-qa": "1",
  "x-hanrei-session": session,
  ...overrides,
});

beforeAll(async () => {
  miniflare = new Miniflare({
    workers: [
      {
        config: {
          name: "",
          compatibilityDate: "2026-07-29",
          env: { DB: { type: "d1", id: "hanrei-dana-test" } },
          manifest: {
            mainModule: "index.mjs",
            modules: {
              "index.mjs": {
                type: "esm",
                contents: "export default { fetch() { return new Response('test') } }",
              },
            },
          },
        },
      },
    ],
  });
  const database = await miniflare.getD1Database("DB");
  const migration = await readFile(migrationPath, "utf8");
  for (const statement of migration
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)) {
    await database.prepare(statement).run();
  }
  bindings = {
    ASSETS: { fetch: async () => new Response("asset", { status: 404 }) } as unknown as Fetcher,
    DB: database as unknown as D1Database,
  };
});

beforeEach(async () => {
  await bindings.DB.prepare("DELETE FROM product_events").run();
});

afterAll(async () => miniflare.dispose());

describe("public surfaces", () => {
  it.each([
    ["/", 'class="docket-glyph"', "https://hanrei-dana.yhay81.com/"],
    ["/guide", 'class="guide-grid"', "https://hanrei-dana.yhay81.com/guide"],
    ["/source", 'class="source-grid"', "https://hanrei-dana.yhay81.com/source"],
    ["/privacy", 'class="privacy-grid"', "https://hanrei-dana.yhay81.com/privacy"],
  ])("%s is a visual product page", async (path, marker, canonical) => {
    const response = await app.request(path, undefined, bindings);
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain(marker);
    expect(html).toContain(`href="${canonical}" rel="canonical"`);
    expect(html).toContain("判例棚");
    expect(html).not.toMatch(/仮説|成功条件|市場スコア|移行候補|実験/u);
    expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("serves an escaped case page with official links", async () => {
    const response = await app.request("/case/96853", undefined, bindings);
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain("令和8(ネ)10014");
    expect(html).toContain("損害賠償請求控訴事件");
    expect(html).toContain('data-open-case="96853"');
    expect(html).toContain("https://www.courts.go.jp/assets/hanrei/hanrei-pdf-96853.pdf");
    expect(response.headers.get("cache-control")).toContain("s-maxage=86400");
  });

  it("publishes every stable and case URL in one sitemap", async () => {
    const response = await app.request("/sitemap.xml", undefined, bindings);
    const sitemap = await response.text();
    expect(response.status).toBe(200);
    expect(sitemap.match(/<loc>/gu)).toHaveLength(1461);
    expect(sitemap).toContain("/case/96853");
    expect(await (await app.request("/health", undefined, bindings)).json()).toEqual({
      cases: 1457,
      dateEnd: "2026-08-01",
      dateStart: "2025-01-01",
      ok: true,
      service: "hanrei-dana",
    });
  });

  it("marks missing records noindex", async () => {
    const response = await app.request("/case/9999", undefined, bindings);
    const html = await response.text();
    expect(response.status).toBe(404);
    expect(html).toContain('content="noindex,nofollow" name="robots"');
  });
});

describe("case search", () => {
  it("returns matching official metadata without the private search index", async () => {
    const response = await app.request(
      "/api/search",
      {
        body: JSON.stringify({ category: "", q: "令和8(ネ)10014", year: 0 }),
        headers: apiHeaders(),
        method: "POST",
      },
      bindings,
    );
    expect(response.status).toBe(200);
    const body = await response.json<{
      results: Array<{ id: string; search_text?: string }>;
      total: number;
    }>();
    expect(body.total).toBeGreaterThan(0);
    expect(body.results[0]?.id).toBe("96853");
    expect(body.results[0]?.search_text).toBeUndefined();
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("stores the outcome but never search text", async () => {
    await app.request(
      "/api/search",
      {
        body: JSON.stringify({ category: "", q: "private investigation phrase", year: 0 }),
        headers: apiHeaders(),
        method: "POST",
      },
      bindings,
    );
    const rows = await bindings.DB.prepare("SELECT * FROM product_events").all<
      Record<string, unknown>
    >();
    expect(rows.results).toHaveLength(1);
    expect(rows.results[0]?.event_name).toBe("no_result");
    expect(JSON.stringify(rows.results)).not.toContain("private investigation phrase");
    expect(rows.results[0]?.is_qa).toBe(1);
  });

  it.each([
    [
      {
        body: JSON.stringify({ q: "著作権" }),
        headers: apiHeaders({ origin: "https://evil.example" }),
        method: "POST",
      },
      403,
    ],
    [
      {
        body: "q=著作権",
        headers: apiHeaders({ "content-type": "text/plain" }),
        method: "POST",
      },
      415,
    ],
    [
      {
        body: JSON.stringify({ category: "invented", q: "", year: 0 }),
        headers: apiHeaders(),
        method: "POST",
      },
      400,
    ],
  ])("rejects unsafe search request %#", async (init, status) => {
    expect((await app.request("/api/search", init, bindings)).status).toBe(status);
  });
});

describe("telemetry and retention", () => {
  it("records allowlisted actions and rejects invented ones", async () => {
    const accepted = await app.request(
      "/api/telemetry",
      {
        body: JSON.stringify({ caseId: "96853", name: "saved" }),
        headers: apiHeaders(),
        method: "POST",
      },
      bindings,
    );
    expect(accepted.status).toBe(202);
    const rejected = await app.request(
      "/api/telemetry",
      {
        body: JSON.stringify({ name: "query_text" }),
        headers: apiHeaders(),
        method: "POST",
      },
      bindings,
    );
    expect(rejected.status).toBe(400);
  });

  it("deletes event rows after 35 days", async () => {
    await bindings.DB.prepare(
      "INSERT INTO product_events(session_hash,event_name,case_id,is_qa,created_at) VALUES('old','visited','',1,1)",
    ).run();
    await scheduled({} as ScheduledEvent, bindings, {} as ExecutionContext);
    expect(
      await bindings.DB.prepare(
        "SELECT event_name FROM product_events WHERE session_hash='old'",
      ).first(),
    ).toBeNull();
  });
});

describe("release assets", () => {
  it("ships substantial code-native visuals without gradients or markup injection", async () => {
    expect((await stat(appPath)).size).toBeGreaterThan(10_000);
    expect((await stat(ogPath)).size).toBeGreaterThan(1_500);
    const appSource = await readFile(appPath, "utf8");
    const styles = await readFile(stylesPath, "utf8");
    expect(appSource).not.toMatch(/innerHTML|eval\(|new Function/iu);
    expect(styles).not.toMatch(/gradient/iu);
    expect(styles).toContain(".docket-glyph");
  });

  it("keeps the production domain, cleanup schedule, and D1 binding configured", async () => {
    const wrangler = await readFile(wranglerPath, "utf8");
    expect(wrangler).toContain("hanrei-dana.yhay81.com");
    expect(wrangler).toContain('"crons"');
    expect(wrangler).toContain('"binding": "DB"');
  });
});
