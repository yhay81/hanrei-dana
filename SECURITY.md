# Security

脆弱性を見つけた場合は、GitHubのPrivate vulnerability reportingから連絡してください。公開Issueに悪用手順や個人情報を投稿しないでください。

## Security boundaries

- 認証・決済・Cookieを持たない。
- 検索と計測APIは同一オリジン要求、JSON content type、入力長、allowlistを検査する。
- 検索語を保存しない。
- クライアント描画は`textContent`とDOM APIだけを使い、取得データをHTMLとして解釈しない。
- CSP、frame拒否、権限拒否、MIME sniffing拒否を全応答に付ける。
- 裁判所PDFは新しいタブで開き、`noopener noreferrer`を付ける。
