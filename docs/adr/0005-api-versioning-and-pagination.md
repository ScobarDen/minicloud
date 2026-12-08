# ADR-0005: Version the API in the path; paginate with page/limit

- Status: accepted
- Date: 2026-12-08

## Versioning

### Decision

URI versioning: every product endpoint lives under `/api/v1/...`
(`app.setGlobalPrefix('api')` + `enableVersioning({ type: URI, defaultVersion: '1' })`
in `apps/api/src/configure-app.ts`). Infrastructure endpoints are
`VERSION_NEUTRAL`: `/api/health`, `/api/docs`.

### Rules

- Additive changes (a new optional field, a new endpoint) stay in v1.
- A breaking change (removed/renamed field, changed meaning, stricter
  validation) gets a v2 controller next to v1: `@Controller({ path: 'servers', version: '2' })`.
- v1 lives until all three clients have moved; the shared `api-client`
  makes that a single-package change.

### Why the path and not a header

Visible in logs, links, Swagger and browser dev tools; trivially routable by
proxies; no client needs custom header logic. The downside (one resource,
several URLs) does not matter here.

## Pagination

### Decision

`?page=1&limit=20` (limit capped at 100), response envelope
`{ items, page, limit, total }` (`Page<T>` in contracts).

### Why not a cursor

|                                     | page/limit                | cursor       |
| ----------------------------------- | ------------------------- | ------------ |
| Jump to page N, show "page 3 of 12" | yes                       | no           |
| Stable under concurrent inserts     | no (items shift)          | yes          |
| Cost on deep pages                  | OFFSET scans skipped rows | constant     |
| Simplicity for the client           | trivial                   | opaque token |

Our lists are short (a customer's servers, support search results) and both
UIs show numbered pages; the support console even keeps the page in the URL.
Offset cost and shifting rows are acceptable at this scale. An infinite feed
or a table with millions of rows (e.g. all `server_events`) would get a
cursor (`createdAt,id` of the last item) instead.
