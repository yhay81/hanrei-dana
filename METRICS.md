# Metrics

Run `npm run metrics` to read the production D1 funnel. Add `-- --Local` for local D1.

## Events

- `visited`: product page loaded
- `searched`: a search returned at least one result
- `no_result`: a search returned no results
- `case_opened`: a local case record was opened
- `saved`: a case was added to the browser-only shelf
- `copied`: citation text was copied
- `pdf_opened`: the official PDF link was opened
- `returned`: the same browser returned after six hours or more

The event schema has no field for search text. QA rows are retained separately and excluded from the real-user funnel. All rows expire after 35 days.
