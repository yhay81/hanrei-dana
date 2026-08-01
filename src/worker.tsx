import { Hono } from "hono";
import type { Context } from "hono";
import { requestId } from "hono/request-id";

import {
  allCases,
  caseCategories,
  caseCount,
  caseYears,
  findCase,
  latestCases,
  normalizeQuery,
  searchCases,
  type CaseRecord,
} from "./domain/cases";

export type Bindings = { ASSETS: Fetcher; DB: D1Database };
type Variables = { requestId: string };
type AppContext = Context<{ Bindings: Bindings; Variables: Variables }>;

class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: 400 | 403 | 404 | 413 | 415,
  ) {
    super(code);
  }
}

const app = new Hono<{ Bindings: Bindings; Variables: Variables }>();
const canonicalOrigin = "https://hanrei-dana.yhay81.com";
const sessionPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const caseIdPattern = /^\d{4,8}$/u;
const telemetryNames = new Set([
  "visited",
  "case_opened",
  "saved",
  "copied",
  "pdf_opened",
  "returned",
]);
const categories = caseCategories();
const years = caseYears();
const dateStart = "2025-01-01";
const dateEnd = "2026-08-01";

const nowSeconds = () => Math.floor(Date.now() / 1000);
const sha256 = async (value: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};
const enforceSameOrigin = (c: AppContext) => {
  const fetchSite = c.req.header("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin") throw new ApiError("cross_site_request", 403);
  const origin = c.req.header("origin");
  if (origin && origin !== new URL(c.req.url).origin) throw new ApiError("cross_site_request", 403);
};
const parseJson = async (c: AppContext, maximumBytes = 2048) => {
  if (!(c.req.header("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    throw new ApiError("unsupported_media_type", 415);
  }
  const raw = await c.req.text();
  if (new TextEncoder().encode(raw).byteLength > maximumBytes) {
    throw new ApiError("payload_too_large", 413);
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new ApiError("invalid_json", 400);
  }
};
const objectPayload = (payload: unknown) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new ApiError("invalid_request", 400);
  }
  return payload as Record<string, unknown>;
};
const optionalCaseId = (value: unknown) => {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string" || !caseIdPattern.test(value)) {
    throw new ApiError("invalid_case", 400);
  }
  return value;
};
const recordEvent = async (c: AppContext, name: string, caseId = "") => {
  const session = (c.req.header("x-hanrei-session") ?? "").toLowerCase();
  if (!sessionPattern.test(session)) return;
  await c.env.DB.prepare(
    "INSERT OR IGNORE INTO product_events (session_hash,event_name,case_id,is_qa,created_at) VALUES (?,?,?,?,?)",
  )
    .bind(
      await sha256(session),
      name,
      caseId,
      c.req.header("x-hanrei-qa") === "1" ? 1 : 0,
      nowSeconds(),
    )
    .run();
};
const publicCase = ({ search_text, ...item }: CaseRecord) => {
  void search_text;
  return item;
};

const Layout = ({
  canonical,
  children,
  description,
  noindex = false,
  title,
}: {
  canonical: string;
  children: unknown;
  description: string;
  noindex?: boolean;
  title: string;
}) => (
  <html lang="ja">
    <head>
      <meta charset="utf-8" />
      <meta content="width=device-width,initial-scale=1" name="viewport" />
      <title>{title}</title>
      <meta content={description} name="description" />
      {noindex ? <meta content="noindex,nofollow" name="robots" /> : null}
      <link href={canonical} rel="canonical" />
      <meta content="website" property="og:type" />
      <meta content="判例棚" property="og:site_name" />
      <meta content={title} property="og:title" />
      <meta content={description} property="og:description" />
      <meta content={canonical} property="og:url" />
      <meta content={`${canonicalOrigin}/og.svg`} property="og:image" />
      <meta content="summary_large_image" name="twitter:card" />
      <meta content="#e9e4d7" name="theme-color" />
      <link href="/favicon.svg" rel="icon" type="image/svg+xml" />
      <link href="/manifest.webmanifest" rel="manifest" />
      <link href="/styles.css" rel="stylesheet" />
      <script defer src="/app.js" />
    </head>
    <body>
      <a class="skip-link" href="#main">
        本文へ
      </a>
      <header class="site-header">
        <a aria-label="判例棚 ホーム" class="wordmark" href="/">
          <span aria-hidden="true" class="wordmark-mark">
            判
          </span>
          <span>例棚</span>
        </a>
        <nav aria-label="サイト案内">
          <a href="/guide">探し方</a>
          <a href="/source">収録範囲</a>
          <a href="/privacy">データ</a>
        </nav>
      </header>
      {children}
      <footer class="site-footer">
        <span>判例棚</span>
        <span>裁判所公開情報から作成</span>
        <a href="https://github.com/yhay81/hanrei-dana">GitHub</a>
      </footer>
    </body>
  </html>
);

const DocketGlyph = () => (
  <div aria-hidden="true" class="docket-glyph">
    <div class="drawer-back" />
    <div class="docket-card card-a">
      <i>令和</i>
      <b>（ワ）</b>
      <span />
      <span />
    </div>
    <div class="docket-card card-b">
      <i>判決</i>
      <b>原文</b>
      <span />
      <span />
    </div>
    <div class="drawer-front">
      <span />
    </div>
  </div>
);

const CoverageSeal = () => (
  <div class="coverage-seal">
    <span class="seal-count">{caseCount().toLocaleString("ja-JP")}件</span>
    <span>2025.01—2026.08.01</span>
    <span>裁判所の公開検索に掲載された裁判例</span>
  </div>
);

const SearchForm = () => (
  <form class="search-form" id="search-form" novalidate>
    <label for="query">事件番号・事件名・裁判所・分類</label>
    <div class="search-slot">
      <input
        autocomplete="off"
        id="query"
        maxlength={100}
        name="q"
        placeholder="例：令和6(ワ)14955 / 著作権 / 東京地方裁判所"
        type="search"
      />
      <button type="submit">
        <span>引く</span>
        <i aria-hidden="true" />
      </button>
    </div>
    <div class="filter-row">
      <label>
        <span>年</span>
        <select id="year-filter" name="year">
          <option value="">すべて</option>
          {years.map((year) => (
            <option value={year}>{year}年</option>
          ))}
        </select>
      </label>
      <label>
        <span>分類</span>
        <select id="category-filter" name="category">
          <option value="">すべて</option>
          {categories.map((category) => (
            <option value={category}>{category}</option>
          ))}
        </select>
      </label>
    </div>
    <p class="search-status" id="search-status" role="status">
      新しい裁判例から並んでいます
    </p>
  </form>
);

const CaseCard = ({ item }: { item: CaseRecord }) => (
  <article class="case-card" data-case-id={item.id}>
    <div class="case-tab">{item.category.replace("裁判例", "")}</div>
    <div class="case-date">
      <time datetime={item.date}>{item.japanese_date}</time>
      <span>{item.court}</span>
    </div>
    <p class="case-number">{item.case_number}</p>
    <h2>{item.title}</h2>
    {item.attributes.length ? (
      <div class="attribute-row">
        {item.attributes.slice(0, 3).map((attribute) => (
          <span>{attribute}</span>
        ))}
      </div>
    ) : null}
    <div class="case-actions">
      <a href={`/case/${item.id}`}>記録を見る</a>
      <button
        data-case-category={item.category}
        data-case-court={item.court}
        data-case-date={item.japanese_date}
        data-case-number={item.case_number}
        data-case-title={item.title}
        data-save-case={item.id}
        type="button"
      >
        棚へ
      </button>
    </div>
  </article>
);

const SavedShelf = () => (
  <aside class="saved-shelf" aria-labelledby="saved-heading">
    <div class="shelf-label">
      <span aria-hidden="true" />
      <h2 id="saved-heading">調べる棚</h2>
      <b id="saved-count">0</b>
    </div>
    <div class="saved-stack" id="saved-stack">
      <p class="empty-shelf">気になる記録の「棚へ」を押すと、この端末に重なります。</p>
    </div>
    <button class="text-button" hidden id="clear-saved" type="button">
      棚を空にする
    </button>
  </aside>
);

const HomePage = () => {
  const canonical = `${canonicalOrigin}/`;
  const description =
    "裁判所が公開する2025年以降の裁判例を、事件番号、事件名、裁判所、日付、分類から探し、公式原文PDFへ進める索引です。";
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    applicationCategory: "ReferenceApplication",
    description,
    isAccessibleForFree: true,
    name: "判例棚",
    operatingSystem: "Any",
    url: canonical,
  };
  return (
    <Layout canonical={canonical} description={description} title="判例棚｜事件番号から、原文へ">
      <main class="desk" id="main">
        <script type="application/ld+json">{JSON.stringify(jsonLd)}</script>
        <section class="search-desk" aria-labelledby="product-title">
          <div class="desk-intro">
            <p class="eyebrow">事件番号から、原文へ。</p>
            <h1 id="product-title">判例棚</h1>
            <CoverageSeal />
          </div>
          <DocketGlyph />
          <SearchForm />
        </section>
        <div class="scope-strip">
          <span aria-hidden="true">公開範囲</span>
          <p>
            すべての判決ではありません。収録期間と裁判所の公開範囲を確かめてから原文を開いてください。
          </p>
          <a href="/source">範囲を見る</a>
        </div>
        <div class="result-layout">
          <section class="result-section" aria-labelledby="results-heading">
            <div class="section-heading">
              <h2 id="results-heading">新しい記録</h2>
              <span id="result-count">{caseCount().toLocaleString("ja-JP")}件から表示</span>
            </div>
            <div class="case-grid" id="case-results">
              {latestCases().map((item) => (
                <CaseCard item={item} />
              ))}
            </div>
          </section>
          <SavedShelf />
        </div>
      </main>
    </Layout>
  );
};

const CasePage = ({ item }: { item: CaseRecord }) => {
  const canonical = `${canonicalOrigin}/case/${item.id}`;
  const description = `${item.japanese_date} ${item.court} ${item.case_number} ${item.title}。裁判所の公式詳細・原文PDFへ進めます。`;
  const citation = `${item.court} ${item.japanese_date} ${item.case_number} ${item.title}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "CreativeWork",
    datePublished: item.date,
    headline: item.title,
    identifier: item.case_number,
    isBasedOn: item.detail_url,
    name: citation,
    url: canonical,
  };
  return (
    <Layout canonical={canonical} description={description} title={`${item.title}｜判例棚`}>
      <main class="case-page" id="main" data-open-case={item.id}>
        <script type="application/ld+json">{JSON.stringify(jsonLd)}</script>
        <a class="back-link" href="/">
          ← 棚へ戻る
        </a>
        <article class="case-sheet">
          <header>
            <div class="case-sheet-tab">{item.category}</div>
            <p>{item.japanese_date}</p>
            <h1>{item.title}</h1>
          </header>
          <dl class="docket-grid">
            <div>
              <dt>事件番号</dt>
              <dd>{item.case_number}</dd>
            </div>
            <div>
              <dt>裁判所</dt>
              <dd>{item.court}</dd>
            </div>
            {item.result ? (
              <div>
                <dt>裁判結果・担当部等</dt>
                <dd>{item.result}</dd>
              </div>
            ) : null}
            {item.attributes.map((attribute) => (
              <div>
                <dt>分類</dt>
                <dd>{attribute}</dd>
              </div>
            ))}
          </dl>
          <div class="primary-actions">
            <a
              data-pdf-open={item.id}
              href={item.pdf_url}
              rel="noopener noreferrer"
              target="_blank"
            >
              原文PDFを開く
            </a>
            <a href={item.detail_url} rel="noopener noreferrer" target="_blank">
              裁判所の詳細
            </a>
          </div>
          <div class="secondary-actions">
            <button
              data-case-category={item.category}
              data-case-court={item.court}
              data-case-date={item.japanese_date}
              data-case-number={item.case_number}
              data-case-title={item.title}
              data-save-case={item.id}
              type="button"
            >
              調べる棚へ
            </button>
            <button data-copy-citation={citation} type="button">
              書誌情報をコピー
            </button>
          </div>
        </article>
        <section class="reading-note">
          <span aria-hidden="true" class="source-stamp">
            原文確認
          </span>
          <div>
            <h2>この棚は索引です</h2>
            <p>
              内容の判断、引用箇所、上訴や確定の状況は、裁判所の原文と最新情報で確認してください。
            </p>
          </div>
        </section>
      </main>
    </Layout>
  );
};

const GuidePage = () => (
  <Layout
    canonical={`${canonicalOrigin}/guide`}
    description="判例棚で事件番号、事件名、裁判所、分類から裁判例を探し、原文を確認する手順。"
    title="探し方｜判例棚"
  >
    <main class="content-page" id="main">
      <header class="content-heading">
        <span>三つの引き出し</span>
        <h1>探し方</h1>
      </header>
      <div class="guide-grid">
        <section>
          <b>一</b>
          <h2>覚えている断片を入れる</h2>
          <p>
            事件番号、事件名の一部、裁判所名、著作権・労働などの分類を、空白で組み合わせられます。
          </p>
        </section>
        <section>
          <b>二</b>
          <h2>年と分類で絞る</h2>
          <p>候補が多いときは年と裁判例の分類を選びます。結果は裁判年月日の新しい順です。</p>
        </section>
        <section>
          <b>三</b>
          <h2>原文へ進む</h2>
          <p>
            記録ページから裁判所の公式PDFと詳細ページを開きます。判例棚は法的評価や要約を加えません。
          </p>
        </section>
      </div>
      <a class="page-cta" href="/">
        棚を引く
      </a>
    </main>
  </Layout>
);

const SourcePage = () => (
  <Layout
    canonical={`${canonicalOrigin}/source`}
    description="判例棚の収録期間、裁判所公開情報との関係、更新方法、網羅性の限界。"
    title="収録範囲｜判例棚"
  >
    <main class="content-page" id="main">
      <header class="content-heading">
        <span>出典の印</span>
        <h1>収録範囲</h1>
      </header>
      <div class="source-grid">
        <section class="source-ledger">
          <h2>収録しているもの</h2>
          <dl>
            <div>
              <dt>件数</dt>
              <dd>{caseCount().toLocaleString("ja-JP")}件</dd>
            </div>
            <div>
              <dt>裁判年月日</dt>
              <dd>
                {dateStart}〜{dateEnd}
              </dd>
            </div>
            <div>
              <dt>取得日</dt>
              <dd>2026-08-01</dd>
            </div>
            <div>
              <dt>元データ</dt>
              <dd>裁判所「裁判例検索」</dd>
            </div>
          </dl>
          <a href="https://www.courts.go.jp/hanrei/search1/index.html" rel="noopener noreferrer">
            裁判所の検索を開く
          </a>
        </section>
        <section>
          <h2>網羅性について</h2>
          <p>
            裁判所自身が「すべての判決等が掲載されているものではない」と案内しています。判例棚も、その公開検索に現れた範囲だけを収録します。
          </p>
          <p>事件の内容、引用箇所、確定状況は必ず原文と最新の公式情報で確認してください。</p>
        </section>
        <section>
          <h2>改変しない項目</h2>
          <p>
            事件番号、事件名、裁判年月日、裁判所名、分類、公式URLを索引化し、AI要約や法的評価は付けません。
          </p>
          <p>
            判決等は著作権法13条に定める権利の目的とならない著作物ですが、判例棚は本文を再配布せず裁判所の原文PDFへ案内します。
          </p>
        </section>
        <section>
          <h2>関係の表示</h2>
          <p>
            個人が運営する非公式サービスです。裁判所による提供、監修、推奨を受けたものではありません。
          </p>
          <a href="https://www.courts.go.jp/outline/" rel="noopener noreferrer">
            裁判所「このサイトについて」
          </a>
        </section>
      </div>
    </main>
  </Layout>
);

const PrivacyPage = () => (
  <Layout
    canonical={`${canonicalOrigin}/privacy`}
    description="判例棚で端末に残る調べる棚と、検索語を含まない最小限の利用計測について。"
    title="データ｜判例棚"
  >
    <main class="content-page" id="main">
      <header class="content-heading">
        <span>端末と計測</span>
        <h1>データ</h1>
      </header>
      <div class="privacy-grid">
        <section>
          <h2>調べる棚</h2>
          <p>
            保存した裁判例は、このブラウザのlocalStorageだけに最大80件残ります。アカウントやCookieは使いません。
          </p>
        </section>
        <section>
          <h2>検索</h2>
          <p>検索語はPOSTで検索処理に使い、URL、利用計測、データベースへ保存しません。</p>
        </section>
        <section>
          <h2>利用計測</h2>
          <p>
            ランダムな端末IDのハッシュ、操作名、任意の裁判例ID、時刻だけを35日間保存します。外部解析や広告識別子は使いません。
          </p>
        </section>
        <section>
          <h2>外部リンク</h2>
          <p>裁判所の詳細やPDFを開いた後の通信と取扱いは、リンク先の方針に従います。</p>
        </section>
      </div>
    </main>
  </Layout>
);

const escapeXml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const xmlResponse = (body: string) =>
  new Response(body, {
    headers: {
      "Cache-Control": "public,max-age=3600,s-maxage=86400",
      "Content-Type": "application/xml; charset=utf-8",
    },
  });

app.use("*", requestId());
app.use("*", async (c, next) => {
  await next();
  c.header(
    "Content-Security-Policy",
    "default-src 'self'; base-uri 'self'; connect-src 'self'; font-src 'self'; form-action 'self'; frame-ancestors 'none'; img-src 'self' data:; object-src 'none'; script-src 'self'; style-src 'self'; upgrade-insecure-requests",
  );
  c.header("Cross-Origin-Opener-Policy", "same-origin");
  c.header("Cross-Origin-Resource-Policy", "same-origin");
  c.header("Permissions-Policy", "camera=(), geolocation=(), microphone=(), payment=(), usb=()");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("X-Request-Id", c.get("requestId"));
});

app.get("/", (c) => {
  c.header("Cache-Control", "public,max-age=60,s-maxage=300");
  return c.html(<HomePage />);
});
app.get("/guide", (c) => c.html(<GuidePage />));
app.get("/source", (c) => c.html(<SourcePage />));
app.get("/privacy", (c) => c.html(<PrivacyPage />));
app.get("/case/:id", (c) => {
  const id = c.req.param("id");
  if (!caseIdPattern.test(id)) return c.notFound();
  const item = findCase(id);
  if (!item) return c.notFound();
  c.header("Cache-Control", "public,max-age=300,s-maxage=86400");
  return c.html(<CasePage item={item} />);
});

app.post("/api/search", async (c) => {
  enforceSameOrigin(c);
  const payload = objectPayload(await parseJson(c));
  const query = typeof payload.q === "string" ? normalizeQuery(payload.q) : "";
  const category = typeof payload.category === "string" ? payload.category : "";
  const year = typeof payload.year === "number" ? payload.year : 0;
  if (category && !categories.includes(category)) throw new ApiError("invalid_category", 400);
  if (year && !years.includes(year)) throw new ApiError("invalid_year", 400);
  const result = searchCases(query, { category: category || undefined, year: year || undefined });
  await recordEvent(c, result.results.length ? "searched" : "no_result");
  c.header("Cache-Control", "no-store");
  return c.json({ results: result.results.map(publicCase), total: result.total });
});

app.post("/api/telemetry", async (c) => {
  enforceSameOrigin(c);
  const payload = objectPayload(await parseJson(c, 512));
  const name = typeof payload.name === "string" ? payload.name : "";
  if (!telemetryNames.has(name)) throw new ApiError("invalid_event", 400);
  await recordEvent(c, name, optionalCaseId(payload.caseId));
  return c.body(null, 202);
});

app.get("/health", (c) =>
  c.json({ cases: caseCount(), dateEnd, dateStart, ok: true, service: "hanrei-dana" }),
);
app.get("/sitemap.xml", () => {
  const stable = ["/", "/guide", "/source", "/privacy"];
  const locations = [...stable, ...allCases().map((item) => `/case/${item.id}`)];
  return xmlResponse(
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${locations.map((path) => `<url><loc>${escapeXml(canonicalOrigin + path)}</loc></url>`).join("")}</urlset>`,
  );
});

app.notFound((c) => {
  c.status(404);
  return c.html(
    <Layout
      canonical={`${canonicalOrigin}/404`}
      description="指定された記録は判例棚にありません。"
      noindex
      title="記録が見つかりません｜判例棚"
    >
      <main class="not-found" id="main">
        <DocketGlyph />
        <h1>その記録は棚にありません</h1>
        <p>事件番号を確かめるか、裁判所の公式検索も確認してください。</p>
        <a href="/">棚へ戻る</a>
      </main>
    </Layout>,
  );
});

app.onError((error, c) => {
  if (error instanceof ApiError)
    return c.json({ error: error.code, requestId: c.get("requestId") }, error.status);
  console.error(
    "request_failed",
    c.get("requestId"),
    error instanceof Error ? error.message : "unknown",
  );
  return c.json({ error: "internal_error", requestId: c.get("requestId") }, 500);
});

export const scheduled = async (_event: ScheduledEvent, env: Bindings, _ctx: ExecutionContext) => {
  await env.DB.prepare("DELETE FROM product_events WHERE created_at < ?")
    .bind(nowSeconds() - 35 * 86400)
    .run();
};

export { app };
export default { fetch: app.fetch, scheduled };
