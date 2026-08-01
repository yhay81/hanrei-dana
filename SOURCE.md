# Data source and scope

## Primary source

- 裁判所「裁判例検索」: <https://www.courts.go.jp/hanrei/search1/index.html>
- 裁判所「このサイトについて」: <https://www.courts.go.jp/outline/>
- 裁判所 `robots.txt`: <https://www.courts.go.jp/robots.txt>
- e-Gov法令検索「著作権法」: <https://laws.e-gov.go.jp/law/345AC0000000048>

裁判所の検索結果に表示される事件番号、事件名、裁判年月日、裁判所名、分類、裁判結果等、公式詳細URL、公式PDF URLを索引化しています。裁判所の案内どおり、元の検索自体がすべての判決等を掲載するものではありません。

## Current build

- Fetched: 2026-08-01
- Judgment date range: 2025-01-01 through 2026-08-01
- Cases: 1,457
- Categories: 6
- Courts: 60
- Missing PDF links: 0
- Duplicate identifiers: 0

生成スクリプトは指定期間を1件の公式検索として扱い、2,000件上限を超えないことを確認して30件単位で取得します。結果ページは1秒間隔で直列取得し、最低件数、取得総数、ID一意性、公式URLを検査します。

## Copyright and attribution

著作権法13条は、裁判所の判決、決定、命令及び審判を同章の権利の目的とならない著作物として定めています。一方、裁判所ウェブサイトの写真、イラスト、編集物、要旨等を一律に自由利用できるとは扱いません。

判例棚は判決本文を保持・再配布せず、事実的な索引情報を表示して裁判所の公式詳細ページと原文PDFへリンクします。裁判所による提供、監修、推奨を受けたサービスではありません。
