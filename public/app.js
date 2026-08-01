(() => {
  "use strict";

  const storageKey = "hanrei-dana-saved-v1";
  const sessionKey = "hanrei-dana-session-v1";
  const visitKey = "hanrei-dana-last-visit-v1";
  const maximumSaved = 80;
  const qa = new URL(window.location.href).searchParams.get("qa") === "1";

  const validSession = (value) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value);

  const getSession = () => {
    try {
      const current = localStorage.getItem(sessionKey) || "";
      if (validSession(current)) return current;
      const created = crypto.randomUUID();
      localStorage.setItem(sessionKey, created);
      return created;
    } catch {
      return crypto.randomUUID();
    }
  };

  const session = getSession();
  const requestHeaders = () => ({
    "content-type": "application/json",
    "x-hanrei-qa": qa ? "1" : "0",
    "x-hanrei-session": session,
  });

  const telemetry = (name, caseId = "") => {
    fetch("/api/telemetry", {
      body: JSON.stringify(caseId ? { caseId, name } : { name }),
      headers: requestHeaders(),
      keepalive: true,
      method: "POST",
    }).catch(() => undefined);
  };

  const readSaved = () => {
    try {
      const parsed = JSON.parse(localStorage.getItem(storageKey) || "[]");
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter(
          (item) =>
            item &&
            typeof item === "object" &&
            /^\d{4,8}$/u.test(String(item.id || "")) &&
            typeof item.title === "string",
        )
        .slice(0, maximumSaved);
    } catch {
      return [];
    }
  };

  const writeSaved = (items) => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(items.slice(0, maximumSaved)));
      return true;
    } catch {
      return false;
    }
  };

  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const makeSavedItem = (item) => {
    const article = element("article", "saved-case");
    const link = element("a", "saved-case-link");
    link.href = `/case/${item.id}`;
    const meta = element("p", "saved-case-meta", `${item.date} · ${item.court}`);
    const number = element("span", "saved-case-number", item.caseNumber);
    const title = element("strong", "", item.title);
    link.append(meta, number, title);
    const remove = element("button", "saved-remove", "外す");
    remove.type = "button";
    remove.dataset.removeSaved = item.id;
    remove.setAttribute("aria-label", `${item.title}を調べる棚から外す`);
    article.append(link, remove);
    return article;
  };

  const renderSaved = () => {
    const stack = document.querySelector("#saved-stack");
    const counter = document.querySelector("#saved-count");
    const clear = document.querySelector("#clear-saved");
    const items = readSaved();
    if (counter) counter.textContent = String(items.length);
    if (clear) clear.hidden = items.length === 0;
    if (!stack) return;
    if (!items.length) {
      stack.replaceChildren(
        element("p", "empty-shelf", "気になる記録の「棚へ」を押すと、この端末に重なります。"),
      );
      return;
    }
    stack.replaceChildren(...items.map(makeSavedItem));
  };

  const savedFromButton = (button) => ({
    category: button.dataset.caseCategory || "",
    court: button.dataset.caseCourt || "",
    date: button.dataset.caseDate || "",
    id: button.dataset.saveCase || "",
    caseNumber: button.dataset.caseNumber || "",
    title: button.dataset.caseTitle || "事件名記載なし",
  });

  const saveCase = (button) => {
    const item = savedFromButton(button);
    const items = readSaved().filter((existing) => existing.id !== item.id);
    const stored = writeSaved([item, ...items]);
    if (!stored) {
      button.textContent = "保存できません";
      return;
    }
    button.textContent = "棚にあります";
    button.classList.add("is-saved");
    telemetry("saved", item.id);
    renderSaved();
  };

  const removeSaved = (id) => {
    writeSaved(readSaved().filter((item) => item.id !== id));
    document.querySelectorAll(`[data-save-case="${CSS.escape(id)}"]`).forEach((button) => {
      button.textContent = button.closest(".case-sheet") ? "調べる棚へ" : "棚へ";
      button.classList.remove("is-saved");
    });
    renderSaved();
  };

  const syncSaveButtons = () => {
    const ids = new Set(readSaved().map((item) => item.id));
    document.querySelectorAll("[data-save-case]").forEach((button) => {
      const selected = ids.has(button.dataset.saveCase || "");
      button.classList.toggle("is-saved", selected);
      if (selected) button.textContent = "棚にあります";
    });
  };

  const makeAttributeRow = (attributes) => {
    const row = element("div", "attribute-row");
    attributes.slice(0, 3).forEach((attribute) => row.append(element("span", "", attribute)));
    return row;
  };

  const makeCaseCard = (item) => {
    const article = element("article", "case-card");
    article.dataset.caseId = item.id;
    article.append(element("div", "case-tab", item.category.replace("裁判例", "")));

    const date = element("div", "case-date");
    const time = element("time", "", item.japanese_date);
    time.dateTime = item.date;
    date.append(time, element("span", "", item.court));
    article.append(date);
    article.append(element("p", "case-number", item.case_number));
    article.append(element("h2", "", item.title));
    if (Array.isArray(item.attributes) && item.attributes.length) {
      article.append(makeAttributeRow(item.attributes));
    }

    const actions = element("div", "case-actions");
    const detail = element("a", "", "記録を見る");
    detail.href = `/case/${item.id}`;
    const save = element("button", "", "棚へ");
    save.type = "button";
    save.dataset.saveCase = item.id;
    save.dataset.caseCategory = item.category;
    save.dataset.caseCourt = item.court;
    save.dataset.caseDate = item.japanese_date;
    save.dataset.caseNumber = item.case_number;
    save.dataset.caseTitle = item.title;
    actions.append(detail, save);
    article.append(actions);
    return article;
  };

  const searchForm = document.querySelector("#search-form");
  const results = document.querySelector("#case-results");
  const resultCount = document.querySelector("#result-count");
  const searchStatus = document.querySelector("#search-status");

  const search = async () => {
    if (!searchForm || !results) return;
    const query = document.querySelector("#query");
    const year = document.querySelector("#year-filter");
    const category = document.querySelector("#category-filter");
    const body = {
      category: category?.value || "",
      q: query?.value || "",
      year: year?.value ? Number(year.value) : 0,
    };
    searchForm.classList.add("is-searching");
    if (searchStatus) searchStatus.textContent = "索引札をめくっています…";
    try {
      const response = await fetch("/api/search", {
        body: JSON.stringify(body),
        headers: requestHeaders(),
        method: "POST",
      });
      if (!response.ok) throw new Error("search_failed");
      const payload = await response.json();
      const items = Array.isArray(payload.results) ? payload.results : [];
      if (items.length) {
        results.replaceChildren(...items.map(makeCaseCard));
      } else {
        const empty = element("div", "no-results");
        empty.append(
          element("span", "no-results-mark", "空"),
          element("h2", "", "一致する記録がありません"),
          element("p", "", "語を減らすか、年・分類を「すべて」に戻してみてください。"),
        );
        results.replaceChildren(empty);
      }
      const total = Number(payload.total || 0);
      if (resultCount) resultCount.textContent = `${total.toLocaleString("ja-JP")}件`;
      if (searchStatus) {
        searchStatus.textContent = total
          ? `${total.toLocaleString("ja-JP")}件のうち、新しい順に${items.length}件`
          : "別の断片でも探せます";
      }
      syncSaveButtons();
    } catch {
      if (searchStatus)
        searchStatus.textContent = "検索できませんでした。少し待ってもう一度お試しください。";
    } finally {
      searchForm.classList.remove("is-searching");
    }
  };

  searchForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    void search();
  });
  document.querySelectorAll("#year-filter, #category-filter").forEach((control) => {
    control.addEventListener("change", search);
  });

  document.addEventListener("click", async (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const save = target.closest("[data-save-case]");
    if (save instanceof HTMLButtonElement) {
      saveCase(save);
      return;
    }
    const remove = target.closest("[data-remove-saved]");
    if (remove instanceof HTMLButtonElement) {
      removeSaved(remove.dataset.removeSaved || "");
      return;
    }
    const copy = target.closest("[data-copy-citation]");
    if (copy instanceof HTMLButtonElement) {
      try {
        await navigator.clipboard.writeText(copy.dataset.copyCitation || "");
        copy.textContent = "コピーしました";
        telemetry("copied", document.querySelector("[data-open-case]")?.dataset.openCase || "");
      } catch {
        copy.textContent = "コピーできません";
      }
      return;
    }
    const pdf = target.closest("[data-pdf-open]");
    if (pdf instanceof HTMLAnchorElement) telemetry("pdf_opened", pdf.dataset.pdfOpen || "");
  });

  document.querySelector("#clear-saved")?.addEventListener("click", () => {
    if (!window.confirm("この端末の調べる棚を空にしますか？")) return;
    writeSaved([]);
    renderSaved();
    syncSaveButtons();
  });

  const recordVisit = () => {
    let previous = 0;
    const current = Date.now();
    try {
      previous = Number(localStorage.getItem(visitKey) || 0);
      localStorage.setItem(visitKey, String(current));
    } catch {
      previous = 0;
    }
    telemetry("visited");
    if (previous && current - previous > 6 * 60 * 60 * 1000) telemetry("returned");
    const openCase = document.querySelector("[data-open-case]")?.dataset.openCase;
    if (openCase) telemetry("case_opened", openCase);
  };

  renderSaved();
  syncSaveButtons();
  recordVisit();
})();
