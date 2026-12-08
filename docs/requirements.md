# MiniCloud requirements

User stories with acceptance criteria. Each story names the code that
implements it, so you can jump from a requirement to the implementation.

Roles: **visitor** (not logged in), **customer**, **support**.

---

## Storefront (apps/site)

### US-1. See the price list

As a visitor I want to see all plans with CPU, RAM, disk and price, so that I can pick one.

- Given plans exist, when I open `/`, then the HTML returned by the server already contains every plan (SSR, no client fetch needed).
- The page has a title, description and `og:*` tags.
- Plans are sorted by price ascending.
- If the api is unavailable, the page still renders and shows an error message.

Code: `apps/site/pages/index.vue`, `apps/api/src/plans/*`.

### US-2. Register

As a visitor I want to create an account with e-mail and password, so that I can order servers.

- Password shorter than 8 characters or an invalid e-mail is rejected with field messages (400, `details`).
- A registered e-mail is rejected with 409.
- After success I see a link to the customer panel.
- The browser talks only to the site origin; the Nuxt server route proxies to the api.

Code: `apps/site/pages/register.vue`, `apps/site/server/api/v1/[...path].ts`, `apps/api/src/auth/*`.

---

## Customer panel (apps/panel)

### US-3. Log in

As a customer I want to log in, so that I see my servers.

- Wrong e-mail or password gives one generic message (no hint which one was wrong).
- The session survives a page reload (tokens in localStorage, user restored via `GET /users/me`).
- An expired access token is refreshed automatically once; if refresh fails, I am sent to login.
- A support account cannot use the panel.

### US-4. List my servers

- I see only my own servers, newest first, 10 per page, without deleted ones.
- Each server shows name, plan, status (colored badge), IP.
- Another customer's server id gives 404, not 403.

### US-5. Order a server

As a customer I want to order a server by picking a plan and a name.

- The api answers `202 Accepted` immediately with status `pending`.
- Name: 3–32 chars, lowercase letters, digits, dashes; otherwise 400.
- Submitting the same order twice (double click, network retry) creates one server: the client sends an `Idempotency-Key`, the api returns the first server for a repeated key.
- The new server appears in my list right away.

Code: `apps/panel/src/views/OrderView.vue`, `apps/api/src/servers/servers.service.ts#order`.

### US-6. Watch statuses live

- Without reloading, I see `pending → provisioning → running` (or `failed`) within seconds.
- When running, the IP appears.
- Updates arrive via Server-Sent Events; on a network blip the stream reconnects by itself.

Code: `apps/panel/src/stores/servers.ts#connectStream`, `apps/api/src/servers/servers.controller.ts#stream`.

### US-7. Start, stop, delete

- Stop is available for `running`, start for `stopped`, delete for any status except `deleting`/`deleted`.
- A command not allowed in the current status returns 409 with the reason.
- Each command answers 202 and moves the server to `stopping`/`starting`/`deleting`; the worker finishes it.

### US-8. See the history of a server

- I see every status change with time and actor (me or the worker).

---

## Support console (apps/support)

### US-9. Log in as support

- Only accounts with role `support` can log in; customers get an error.
- Every `/api/v1/support/*` endpoint answers 403 to customers (enforced by the api, not only by the UI).

### US-10. Find users and servers

- Search users by part of the e-mail, paged.
- Search servers by part of the name, exact id or owner e-mail, filter by status, paged.
- Filters are part of the URL, so a search can be shared as a link.

### US-11. Investigate and retry a failed provisioning

- On a server page I see its full `ServerEvent` history.
- For a `failed` server there is a "Retry provisioning" button; it moves the server to `pending` and sends a new provision command.
- The retry is recorded in the history with my user as the actor.

### US-12. Status report

- I see a table "plan × status → count" (built with a TypeORM QueryBuilder `GROUP BY`).

---

## Worker (apps/worker)

### US-13. Provision servers asynchronously

- Provisioning takes 2–5 s (simulated) and fails randomly (30% by default).
- A failed attempt is retried after a delay, up to 3 attempts in total.
- After the 3rd failure the server becomes `failed` and the message goes to the dead-letter queue.
- A redelivered message never provisions the same server twice.
- Every status change is written to `server_events` and published as `server.status`.

---

## Non-functional

- `docker compose up --build` starts the whole system with no manual steps; migrations and seed run automatically.
- `pnpm typecheck`, `pnpm test`, `pnpm lint` pass from the repo root.
- Every error response has the same JSON shape (`ApiError` in `packages/contracts`).
- OpenAPI docs at `/api/docs`, health at `/api/health`.
- No container runs as root.
