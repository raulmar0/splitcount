# Entre shared groups

This Cloudflare Worker keeps one SQLite-backed Durable Object per group and one private directory per Google account. Both the static site and the Cloudflare Pages adapter use the same Worker. Google authentication recovers account references; possession of a group's secret link still permits reading and editing it. There is no stored Google token, duplicated account ledger, or public group directory.

## Local development

Use Node.js 22.18 or newer. Dependencies are separate from the frontend:

```sh
cd sync-server
npm ci
npm test
npm run dev
```

The API listens on `http://127.0.0.1:8787`. Set `ENTRE_SYNC_PORT` to use another port. Vite's CORS middleware is disabled so the Worker enforces the same origin rules locally. Local Durable Object storage survives server restarts under the ignored Cloudflare local-state directory.

## Build and deploy

The project uses the Cloudflare `cf` CLI and `cloudflare.config.ts`. It does not use Wrangler configuration. The account ID and Worker name are explicit so it cannot silently replace the unrelated Pizarra service.

```sh
cd sync-server
npm run build
# After review and authorization to deploy:
npm run deploy
```

The deployed API origin is `https://entre-sync.raulhdz40.workers.dev`. The first deployment creates the `GroupLedger` SQLite Durable Object namespace through the config's exports declaration. Cloudflare authentication must already exist on the machine; no API secret is embedded in the repository. Build artifacts and local state are ignored.

Deployment verified on 2026-10-27: Cloudflare version `5e286e15-6235-4168-b0dc-5e5522c6ac40`, API version `1.0.0`. Production smoke checks exercised health, a synthetic create near the 256 KiB body cap, authenticated reads and patches, concurrent independent expense inserts, idempotent retry, conflict responses and CORS. Synthetic histories were cleared afterward.

If authenticated reads/writes fail or concurrent expenses disappear, restore a reviewed working backend snapshot, run `npm ci`, and redeploy. Preserve the Worker name, `GroupLedger` export and `GROUPS` binding so existing stored groups remain available; do not delete/recreate the namespace as part of a code rollback.

Account synchronization adds the SQLite `AccountDirectory` export and `ACCOUNTS` binding; it does not rename or migrate `GroupLedger`. Deploy this backend before publishing the new frontend. After the first account deployment, preserve **both** Durable Object exports and bindings in rollbacks, even if account UI is temporarily disabled. No account namespace migration has been deployed merely by building this checkout.

Official configuration documentation: <https://developers.cloudflare.com/cf/projects/cloudflare-config/>.

## HTTP API

Responses use `Cache-Control: no-store` and JSON, except the HTML/JPEG invitation previews and empty OPTIONS responses. A browser origin must be exactly `https://splitcount.raulmar.com` or `https://raulmar0.github.io`, or HTTP/HTTPS localhost or `127.0.0.1` with an optional port. Device sessions require an Origin header. Bearer-only requests still work without one. Allowed CORS headers are Content-Type and Authorization; supported methods are GET, POST, PATCH, DELETE and OPTIONS.

- `GET /health`: `{ "service": "entre-sync", "version": "1.0.0" }`.
- `GET /auth/me`, `Authorization: Bearer <Google ID token>`: verifies Google's RS256 signature with cached, rotating public JWKS, issuer, the configured client audience, issue time, expiry, stable subject and verified email. Returns `{ "user": { "id": sub, "name": name, "email": email }, "expiresAt": milliseconds }`. Invalid credentials return 401; missing configuration or unavailable Google verification returns 503. This route does not allocate group storage, persist tokens or issue session cookies.
- `POST /groups`, JSON `{ "group": group }`: creates a new UUID identity and returns HTTP 201 `{ "group": canonicalGroup, "revision": 1, "token": secret }`. Local group IDs are replaced. The random secret is 32 bytes encoded as 43 base64url characters. Only its SHA-256 hash is persisted.
- `GET /groups/:uuid`, `Authorization: Bearer <secret>`: returns `{ "group": group, "revision": number }`. With `?revision=N`, the reply omits `group` when N is still the current revision, so polling an unchanged ledger costs a few bytes.
- `PATCH /groups/:uuid`, same authorization, JSON `{ "changes": [...] }`: atomically validates, merges and persists changes; returns `{ "group": group, "revision": number }`. Each accepted patch increments the revision, including safe retries.
- `GET /groups/:uuid/preview`, same authorization: returns `{ key }`, with a null key if the browser needs to render and upload the JPEG. Repeated shares reuse the existing key.
- `POST /groups/:uuid/preview`, same authorization, JSON `{ revision, image }`: accepts a browser-rendered 1200×630 JPEG in base64 within the existing 256 KiB request limit. Returns `{ key }` or `409 stale_preview` for an outdated revision. Each ledger keeps one card outside the financial record. A change to the group name or member names retires it without changing existing edit permissions.
- `GET` or `HEAD /i/:uuid/:key` and `/i/:uuid/:key.jpg`: the random preview key grants access only to the card and its name metadata. The HTML forwards the original fragment to the app in the browser. Retired pages still forward invitations but show generic metadata; retired images return 404.

Missing or incorrect authorization returns 401. Unknown valid UUIDs return 404. A conflict returns HTTP 409 `{ "error": "conflict", "message": "…", "group": latestGroup, "revision": latestRevision }`. Validation returns 400, oversized requests 413, unsupported content types 415, and disallowed browser origins 403. Other errors use `{ "error": code, "message": safeMessage }`; internal errors reveal no storage details.

There is no public list, lookup by name, initialization or ledger deletion endpoint.

Local groups have no product count limit. The browser permits one shared group in its guest workspace, counting both created groups and joined invitations. The anonymous `/groups` API has no persistent guest identity, so that browser limit is not a server-enforced per-person quota. Clearing browser data or using another browser creates a separate guest workspace.

## Private account directory

All `/account/groups` requests require either a verified Splitcount device session or `Authorization: Bearer <Google ID token>`. The Worker validates access for every request and derives the directory namespace from the verified identity. It strips cookies and authorization before forwarding to the internal Durable Object. The directory stores private group capabilities and the selected member identity so another authenticated device can recover them. Group storage retains only each capability's hash; recoverable keys in the directory are protected by Google authentication and Cloudflare storage, not by end-to-end encryption.

- `GET /account/groups`: `{ revision, groups: [{ id, token, selfId, version, sourceId }] }`, containing only active references.
- `POST /account/groups`: `{ sourceId, group, selfId }` creates a ledger, or `{ sourceId, id, token, selfId }` associates an existing one after verifying the key. Returns `{ entry, envelope: { group, revision }, revision }`. `selfId` is null or an existing member ID. An active association preserves its current identity.
- `PATCH /account/groups/:uuid`: `{ selfId, version }` updates the account's selected member with compare-and-swap; returns `{ entry, revision }`.
- `DELETE /account/groups/:uuid`: `{ version }` removes only this account's reference, not the ledger or other accounts' access; returns `{ revision }`.

`sourceId` is a stable operation ID of up to 160 characters. The directory persists a create reservation (random UUID/key, original snapshot and fingerprint) before touching a ledger, allowing retries across interruption or a lost response. Finalized reservations retain only their fingerprint/reference. A changed initial payload returns `409 operation_conflict`, never an overwrite. A source ID that has been removed returns `410 group_removed`; explicit rejoining requires a fresh source ID.

Identity/removal conflicts return `409 account_conflict` with authoritative `{ entry, revision }`; `entry: null` means the reference was removed. Versions remain monotonic across removal and rejoin, fencing old deletion attempts. Account writes are serialized across storage and ledger awaits. An identical accepted operation can be retried without duplicating groups.

Each Google account permits six active/reserved shared groups, counting both created groups and joined invitations. Pending creates reserve capacity before ledger allocation, so concurrent requests cannot claim the same final slot. Removing an account reference frees its slot. Existing directories above six remain readable and editable; accepted retries and persisted create reservations remain recoverable, while new groups or invitations require capacity below six. Linking an already active group does not consume another slot.

Technical limits remain: 1,000 lifetime operation records/tombstones, 1 MiB of directory state, 256 KiB + 1 KiB per streamed create/link request and 1 KiB per identity/removal request. Exhaustion returns `account_limit` rather than evicting tombstones and allowing stale resurrection. Increasing these technical limits requires a reviewed storage strategy; no automatic tombstone compaction is implemented.

The client requests a bounded directory and fetches its ledgers with at most four concurrent reads. It reconciles the cached shared account list only after full validated recovery, preserving browser-local groups and local edits made while reads are in flight, rejects stale revisions, pauses list replacement while forms are open, and aborts session-bound requests on logout/expiry. Guest and account caches are separate. Google credentials remain memory-only; there are no Google refresh tokens.

## Device sessions

Deploy the Worker before the frontend. Existing clients can still use the Google bearer flow. The Worker needs no new binding, secret or migration. The optional Cloudflare Pages frontend needs a `SYNC` service binding to this Worker.

- `POST /auth/pair` accepts a Google ID token and `{ challenge }` from the browser, returning a six-digit code, expiry and email without issuing a browser session. The installed app keeps a random verifier in its own tab, sending only its SHA-256 challenge in the sign-in link. `AccessRegistry` binds each code to that challenge, origin and verified profile for at most five minutes. Five failed attempts or one successful exchange retire the code. A fresh code replaces the previous one for that account or challenge.
- `POST /auth/session` requires an allowed origin and either a valid Google ID token or `Authorization: Pair <verifier>.<code>`. It returns the verified profile with the assertion expiry and a random `sessionId` selector, and sets a separate `__Host-` cookie (`Secure; HttpOnly; SameSite=None; Partitioned; Path=/`). The Pages adapter keeps the API on the same origin. The client checks that the browser accepted the cookie before remembering the selector in `splitcount-session-v1`.
- `GET /auth/me`, `/account/groups` and `/admin/*` accept `Authorization: Session <sessionId>` with the corresponding cookie and original allowed origin. `AccessRegistry` checks the hash of the origin, selector and cookie, the absolute 30-day expiry and current approval. It retains at most ten device records per Google subject. Only a fresh Google assertion can create a new session. A failed network check does not invalidate the selector.
- `DELETE /auth/session` revokes just that device session and expires its cookie. The browser also discards the selector immediately, even offline. If the request cannot reach the server, the server record remains until expiry or eviction.

## Google configuration

`cloudflare.config.ts` declares `GOOGLE_CLIENT_ID` as a public text binding using `src/google-config.js` from the parent app. For installed-app pairing, register `https://splitcount.raulmar.com/auth/google` as an authorized redirect URI. The Pages adapter checks Google's CSRF cookie against the posted value and forwards only the ID token and challenge to `/auth/pair` on the `SYNC` binding. Neither this flow nor direct web sign-in needs the OAuth client secret or downloaded credential JSON. Do not deploy them as static assets or commit them. `jose` is the Worker's JWT verification dependency; install this project's dependencies before running the root test suite as well.

The browser includes cookies only for device session creation, verification, use and revocation. Existing origin validation and preflight rules apply to `/auth/me` and the account routes; profiles and errors use `Cache-Control: no-store`. Neither Google identity tokens nor device sessions replace the invitation capability on `/groups/:uuid`. Account recovery does not add member roles or revoke existing invitation keys.

## Changes and concurrency

The frontend and Worker import `src/sync-protocol.js` from the parent app. `diffGroups(before, after)` returns changes of this form:

```js
{
  collection: 'expenses', // also 'settlements' or 'members'
  id: 'stable-entity-id',
  before: oldEntity,      // null for insert
  after: newEntity,       // null for delete
}
```

Group details use `{ collection: 'details', before: { name, emoji, currency, description }, after: { name, emoji, currency, description } }` without an entity ID. Identity and device metadata never become changes.

`applyChanges(current, changes)` returns an independent canonical group. It applies a change if the current entity equals `before`, accepts an already-matching `after` as an idempotent retry, and throws `SyncConflictError` (`code: 'conflict'`) otherwise. Object-key order is irrelevant; array order inside an entity is meaningful. Distinct new expenses from the same base both survive. Conflicting batches never partially persist. Invalid changes throw `SyncValidationError` (`code: 'invalid_changes'` or `'invalid_group'`). Each Durable Object serializes reads, authorization and writes across asynchronous operations.

The service reuses the app's `validateState` for splits, cents, dates, references and unique IDs. There is no product count limit on expenses, repayments or changes in a batch. Shared groups allow at most 100 members; IDs are at most 128 characters, names 160, expense titles 240, emoji 32, and descriptions/notes 4,000. Streamed create/patch request bodies and complete canonical groups are capped at 256 KiB. These technical byte limits still bound the history that fits in a shared group, and a large replacement diff may exceed the request limit even when each individual group snapshot fits. Currency cannot change when the current group has expense or repayment history, including a patch that deletes that history. Canonical storage strips all unrecognized group/member/expense/repayment fields.

Clients should poll the authenticated GET endpoint every three seconds while a shared group is active. Keep the bearer token in the URL fragment and local device metadata so the web host does not receive it. Anyone with the link can edit; sharing that link grants group access.

## Verification

`npm test` exercises the real service over a small in-memory substitute for Cloudflare storage and namespace bindings: token hashing and access checks, strict CORS, streamed byte limits, durable recreation, concurrent patches, retries, safe failures, and atomic conflicts/validation. `npm run build` verifies the Worker and shared protocol bundle together.

## Account approval registry and admin push

`AccessRegistry` / `ACCESS` is a singleton SQLite Durable Object in addition to the existing `GroupLedger` / `GROUPS` and `AccountDirectory` / `ACCOUNTS`. Deploy it before the approval-aware frontend. Preserve all three namespaces during rollback; removing the access registry loses approval history and push keys. Missing or unavailable access storage fails closed with 503 for Google account access. Existing anonymous capability routes are unchanged. Pending users use those same guest routes with the browser limit of one shared group and unlimited local groups; approval gates account-directory synchronization and its six-group allowance.

Google-signed verified email `raulhdz40@gmail.com` alone grants admin access. No role or email supplied in a request body can grant it. `GET /auth/me` adds `access: {status: "pending" | "approved" | "rejected", isAdmin: boolean}`. Non-owner identities not already in the registry enter pending, including existing accounts first seen after this deployment. Every account-directory route rechecks the durable decision; pending/rejected requests return 403 `account_pending` / `account_rejected` before accessing account data. The owner always remains approved.

Authenticated owner APIs:

- `GET /admin/accounts`: `{revision, accounts}`; rows contain verified identity, status, integer millisecond timestamps and version. Owner is excluded.
- `PATCH /admin/accounts/:encodedSubject`: `{status: "approved" | "rejected", version}`; returns `{revision, account}`, or 409 `access_conflict` with the authoritative row. The owner cannot revoke themselves.
- `GET /admin/push`: `{publicKey, subscriptions, endpoints}`; no private VAPID or subscription authentication keys are returned.
- `POST /admin/push`: `{subscription}` saves a validated browser subscription. `DELETE /admin/push`: `{endpoint}` removes one.
- `POST /admin/push/test`: sends a generic test notification; returns `{sent, expired, failed, errors: [{provider, status}]}`. If every attempted delivery fails, returns HTTP 502 with `push_delivery_failed` and a safe diagnostic; partial success, no devices, and expired-only results remain HTTP 200.

The registry serializes decisions and persistence, caps at 2,000 accounts, 2 MiB canonical state and ten notification devices, and does not evict account history. A request is committed before a single best-effort notification attempt; repeated sign-ins do not retry or duplicate alerts. Push delivery runs under Durable Object `waitUntil`, has a five-second network timeout, and prunes 404/410 endpoints through the mutation queue so background cleanup cannot rewind approvals. Failed push delivery does not block sign-in or lose the pending row. Manual test delivery is bounded too.

VAPID P-256 keys are generated with WebCrypto once and kept in durable storage. Empty-body POSTs use RFC 8292 authentication and a five-minute TTL; the service worker displays fixed generic text. No applicant profile is transmitted to browser push providers. Subscription endpoints must use HTTPS and recognized browser push hosts, including the exact Chromium staging host `jmt17.google.com`; credentials, custom ports, fragments and redirects are rejected. Subscription P-256/auth keys are validated. This uses existing Cloudflare resources and no new dependency. Real notification delivery requires a user-granted browser permission and a published service worker; iOS/iPadOS users open the installed Home Screen app.

Production release verified on 2026-10-28: Worker version `1b0ead79-62ac-4af5-9a22-84e58c94a604`, frontend 1.1.0. Existing group/account bindings were retained and `AccessRegistry` was added. Live checks covered anonymous/private authorization, one guest shared group, six account shared groups with server rejection of a seventh, and a synthetic 2,001-movement history (cleared afterward). A real second-account request was approved, revoked and approved again; push delivery and notification-click navigation were confirmed by the owner. Temporary account and browser QA groups were removed.

Outbound push uses `redirect: "manual"` and explicitly rejects every 3xx response. Cloudflare Workers does not implement fetch's `redirect: "error"`, which would throw before sending ([Request runtime documentation](https://developers.cloudflare.com/workers/runtime-apis/request/)). The VAPID key pair remains durable across deployments.

Custom domain enabled on 2026-10-28: `https://splitcount.raulmar.com` is an exact allowed browser origin; the previous GitHub Pages origin stays allowed for compatibility. Worker version `6b630607-49ff-443a-8ab3-468e67a416be` preserves all three Durable Object namespaces. Production health and CORS were verified from the new origin. The static frontend uses GitHub Pages with a Vercel-managed DNS CNAME and HTTPS enforcement.
