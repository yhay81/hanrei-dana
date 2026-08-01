#!/usr/bin/env python3
"""Build a deterministic recent-case index from the Courts in Japan public search."""

from __future__ import annotations

import argparse
import dataclasses
import datetime as dt
import html.parser
import json
import pathlib
import re
import time
import unicodedata
import urllib.parse
import urllib.request
import urllib.robotparser

BASE_URL = "https://www.courts.go.jp/hanrei/search1/index.html"
ORIGIN = "https://www.courts.go.jp"
USER_AGENT = "HanreiDanaDataBuilder/0.1 (+https://github.com/yhay81/hanrei-dana)"
PAGE_SIZE = 30
EXPECTED_MINIMUM_CASES = 1_000


def japanese_era(value: dt.date) -> tuple[str, int]:
    if value >= dt.date(2019, 5, 1):
        return "令和", value.year - 2018
    if value >= dt.date(1989, 1, 8):
        return "平成", value.year - 1988
    return "昭和", value.year - 1925


def date_parameters(start: dt.date, end: dt.date, offset: int) -> dict[str, str]:
    from_era, from_year = japanese_era(start)
    to_era, to_year = japanese_era(end)
    return {
        "filter[judgeDateMode]": "2",
        "filter[judgeGengoFrom]": from_era,
        "filter[judgeYearFrom]": str(from_year),
        "filter[judgeMonthFrom]": str(start.month),
        "filter[judgeDayFrom]": str(start.day),
        "filter[judgeGengoTo]": to_era,
        "filter[judgeYearTo]": str(to_year),
        "filter[judgeMonthTo]": str(end.month),
        "filter[judgeDayTo]": str(end.day),
        "sort": "1",
        "offset": str(offset),
    }


@dataclasses.dataclass
class ParsedRow:
    category: str = ""
    detail_url: str = ""
    pdf_url: str = ""
    paragraphs: list[list[str]] = dataclasses.field(default_factory=list)


class ResultsParser(html.parser.HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.rows: list[ParsedRow] = []
        self.total: int | None = None
        self._in_results_table = False
        self._table_depth = 0
        self._row: ParsedRow | None = None
        self._cell = ""
        self._paragraph: list[str] | None = None
        self._anchor_href = ""
        self._anchor_text: list[str] | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = dict(attrs)
        classes = set((values.get("class") or "").split())
        if tag == "table" and "search-result-table" in classes:
            self._in_results_table = True
            self._table_depth = 1
            return
        if self._in_results_table and tag == "table":
            self._table_depth += 1
        if not self._in_results_table:
            return
        if tag == "tr":
            self._row = ParsedRow()
        elif tag in {"th", "td"}:
            self._cell = tag
        elif tag == "p" and self._row is not None:
            self._paragraph = []
        elif tag == "a" and self._row is not None:
            self._anchor_href = values.get("href") or ""
            self._anchor_text = []

    def handle_endtag(self, tag: str) -> None:
        if not self._in_results_table:
            return
        if tag == "a" and self._row is not None and self._anchor_text is not None:
            label = clean_text(" ".join(self._anchor_text))
            absolute = urllib.parse.urljoin(BASE_URL, self._anchor_href)
            if "detail" in self._anchor_href:
                self._row.category = label
                self._row.detail_url = absolute
            elif "hanrei-pdf" in self._anchor_href:
                self._row.pdf_url = absolute
            self._anchor_text = None
            self._anchor_href = ""
        elif tag == "p" and self._row is not None and self._paragraph is not None:
            text = clean_text(" ".join(self._paragraph))
            self._row.paragraphs.append(text.split(" ") if text else [])
            self._paragraph = None
        elif tag in {"th", "td"}:
            self._cell = ""
        elif tag == "tr" and self._row is not None:
            if self._row.detail_url and self._row.pdf_url:
                self.rows.append(self._row)
            self._row = None
        elif tag == "table":
            self._table_depth -= 1
            if self._table_depth <= 0:
                self._in_results_table = False

    def handle_data(self, data: str) -> None:
        total_match = re.search(r"([0-9,]+)件中", data)
        if total_match:
            self.total = int(total_match.group(1).replace(",", ""))
        if self._anchor_text is not None:
            self._anchor_text.append(data)
        if self._paragraph is not None:
            self._paragraph.append(data)


def clean_text(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip()


def gregorian_date(value: str) -> str:
    match = re.fullmatch(r"(令和|平成|昭和)(\d+)年(\d+)月(\d+)日", value)
    if not match:
        raise ValueError(f"Unrecognized Japanese date: {value}")
    era, year, month, day = match.groups()
    base = {"令和": 2018, "平成": 1988, "昭和": 1925}[era]
    return dt.date(base + int(year), int(month), int(day)).isoformat()


def to_record(row: ParsedRow) -> dict[str, object]:
    if len(row.paragraphs) < 2 or len(row.paragraphs[0]) < 1 or len(row.paragraphs[1]) < 2:
        raise ValueError(f"Incomplete result row: {row}")
    first = row.paragraphs[0]
    second = row.paragraphs[1]
    case_number = first[0]
    title = " ".join(first[1:]) or "事件名記載なし"
    japanese_date = second[0]
    date = gregorian_date(japanese_date)
    court = second[1]
    result = second[2] if len(second) >= 3 else ""
    attributes = [
        item
        for paragraph in row.paragraphs[2:]
        for item in paragraph
        if item not in {"全文", "要旨"}
    ]
    identifier = re.search(r"/(\d+)/detail\d+/", row.detail_url)
    if not identifier:
        raise ValueError(f"Missing case identifier: {row.detail_url}")
    searchable = unicodedata.normalize(
        "NFKC",
        clean_text(
            " ".join(
                [case_number, title, japanese_date, date, court, result, row.category, *attributes]
            )
        ),
    ).lower()
    return {
        "id": identifier.group(1),
        "category": row.category,
        "case_number": case_number,
        "title": title,
        "date": date,
        "japanese_date": japanese_date,
        "year": int(date[:4]),
        "court": court,
        "result": result,
        "attributes": attributes,
        "detail_url": row.detail_url,
        "pdf_url": row.pdf_url,
        "search_text": searchable,
    }


def fetch(url: str) -> str:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=30) as response:
        if response.status != 200:
            raise RuntimeError(f"Unexpected HTTP {response.status}: {url}")
        return response.read().decode("utf-8")


def build(start: dt.date, end: dt.date) -> list[dict[str, object]]:
    robots = urllib.robotparser.RobotFileParser(f"{ORIGIN}/robots.txt")
    robots.read()
    if not robots.can_fetch(USER_AGENT, BASE_URL):
        raise RuntimeError("Courts in Japan robots.txt does not allow this index build")

    records: dict[str, dict[str, object]] = {}
    offset = 0
    total: int | None = None
    while total is None or offset < total:
        url = f"{BASE_URL}?{urllib.parse.urlencode(date_parameters(start, end, offset))}"
        parser = ResultsParser()
        parser.feed(fetch(url))
        if parser.total is None:
            raise RuntimeError(f"Could not read result count at offset {offset}")
        total = parser.total
        if total > 2_000:
            raise RuntimeError("Courts search capped this query above 2,000; narrow the date range")
        if not parser.rows:
            raise RuntimeError(f"No result rows at offset {offset} of {total}")
        for row in parser.rows:
            record = to_record(row)
            records[str(record["id"])] = record
        offset += PAGE_SIZE
        if offset < total:
            time.sleep(1.0)

    ordered = sorted(records.values(), key=lambda item: (str(item["date"]), str(item["id"])), reverse=True)
    if len(ordered) != total:
        raise RuntimeError(f"Expected {total} unique cases, built {len(ordered)}")
    if len(ordered) < EXPECTED_MINIMUM_CASES:
        raise RuntimeError(f"Refusing partial index with only {len(ordered)} cases")
    return ordered


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True, type=pathlib.Path)
    parser.add_argument("--start", required=True, type=dt.date.fromisoformat)
    parser.add_argument("--end", required=True, type=dt.date.fromisoformat)
    args = parser.parse_args()
    if args.end < args.start:
        raise SystemExit("--end must not precede --start")
    records = build(args.start, args.end)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(records, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"cases": len(records), "start": args.start.isoformat(), "end": args.end.isoformat()}))


if __name__ == "__main__":
    main()
