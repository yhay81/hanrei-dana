# 判例棚

事件番号、事件名、裁判所、裁判年月日、分類から近年の裁判例を探し、裁判所の公式詳細ページと原文PDFへ進む非公式索引です。

- Production: <https://hanrei-dana.yhay81.com>
- Source: 裁判所「裁判例検索」
- Coverage: 裁判年月日が2025-01-01〜2026-08-01の公開裁判例1,457件

## Development

```powershell
npm install
npm run cases:build
npm run check
npm test
npm run build
```

データ生成は裁判所の`robots.txt`を確認し、結果ページを1秒間隔で直列取得します。検索結果が2,000件を超える場合、件数が1,000件を下回る場合、重複・欠損がある場合は更新を中止します。

## Boundaries

- すべての判決を収録するものではありません。
- AI要約、法的評価、類似判例の推奨は行いません。
- 判決PDF本文を再配布せず、裁判所の公式URLへリンクします。
- 調べる棚はブラウザ内だけに最大80件保存します。
- 検索語はURL、D1、テレメトリへ保存しません。

アプリケーションコードはMIT Licenseです。収録情報の出典と取扱いは[SOURCE.md](SOURCE.md)を参照してください。
