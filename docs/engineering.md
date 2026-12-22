# Panic Design engineering notes

[Product overview](../README.md) · [简体中文](engineering.zh-CN.md) · [Gateway source](https://github.com/AndrewWangDev/Panic_Design_Gateway) · [Agent Skill](../public/SKILL.md)

The contracts below describe the [control-plane source](../src) and the [Gateway request handler](https://github.com/AndrewWangDev/Panic_Design_Gateway/blob/main/src/index.ts). See [verification and development](#6-verification-and-development) for CI and release records.

## 1. Independent planes

![Panic Design architecture](readme/architecture.svg)

The control plane is Next.js/OpenNext with Auth.js, Prisma and Cloudflare bindings. A validated AI AutoFill request uses Workers AI to propose experiment settings for the user to review. Users review the result, then mint an expiring signed policy. The control plane's Web, REST and MCP surfaces share the token lifecycle and quota model.

The data plane is a Hono Worker. It consumes the policy through a dedicated chaos JWT carried by the caller, verifies it using HS256, checks target safety and D1-backed revocation, evaluates request scope, and injects the selected behavior or proxies the request. The Gateway handles the request independently of the control-plane application and checks its shared D1 state.

## 2. Experiment parameters and API contracts

| Field | Contract |
| :--- | :--- |
| `targetHost` | Authorized public target host; the gateway constructs the upstream URL using the token target and request path. |
| `fault` | `latency`, `502`, `504`, `429`, `444` |
| Latency / jitter | Both 0–10,000 ms; jitter cannot exceed base latency in latency mode. |
| `packetLoss` | 0–100% per-eligible-request probability of an observable drop signal (empty HTTP 444) in latency mode. |
| `distribution` | `Uniform`, `Normal`, `Spikes` |
| `mutilationStrategy` | `None`, `Unexpected EOF`, `Type Poisoning`, `Empty Shell` |
| Web TTL | 3–10,080 minutes; canonical integer seconds 180–604,800 |
| Agent TTL | `customTtl` 0.05–2 hours; default 0.25 hours |
| Active tokens | Up to 5 concurrent active tokens per account |
| Account quota | Shared invocation quota of 30/hour and 100/day (UTC windows) across Web/REST/MCP token minting, Dashboard RUN probes, AI What-if, and AI AutoFill |

Web AutoFill normalizes integer minutes; the Web mint path accepts canonical `ttlSeconds` and validates conflicting legacy hour values. Agent mint uses `customTtl` in hours. In non-latency modes the latency-only policy fields do not imply additional network faults.

Sources: [`chaosParams.ts`](../src/lib/chaosParams.ts), [`chaosTokens.ts`](../src/lib/services/chaosTokens.ts), [`server.ts`](../src/lib/mcp/server.ts).

### Injection semantics

Synthetic status faults return HTTP responses without requiring a real upstream failure. Direct `fault="444"` and a sampled drop in `fault="latency"` both stop upstream forwarding and return an empty HTTP 444. The response is intentional: without it, a request lost before reaching the gateway and a deliberate silent drop at the gateway can be indistinguishable from the client alone. A timeout or missing response is therefore inconclusive without independent audit evidence. With valid, scope-matching requests, `packetLoss=0` never selects the drop branch, `packetLoss=100` always selects it, and intermediate values are probabilistic, not exact finite-sample ratios. A miss continues through normal policy and upstream processing, not necessarily HTTP 200.

The Gateway emits the authoritative response header `X-Chaos-Executed-Fault` (stripping any upstream-supplied `x-panic-*` and `X-Chaos-*` headers first) and records the identical actual execution outcome in `ChaosLog.injectedFault` using a deterministic 6-tier precedence:
1. Scope mismatch (`failOpenMode`): `PASSTHROUGH_UPSTREAM_ERROR` (if upstream `fetch()` failed) or `PASSTHROUGH`.
2. Short-circuit synthetic fault: `502`, `504`, `429`, `444` (direct mode), or `DROP_444` (probabilistic `packetLoss` hit, `statusCode=444`).
3. Upstream `fetch()` transport failure under an active policy: `UPSTREAM_ERROR` (`statusCode=502`; Gateway-internal processing exceptions return HTTP 500 instead of `UPSTREAM_ERROR`).
4. Applied response mutation: `MUTATION:Empty Shell`, `MUTATION:Unexpected EOF`, or `MUTATION:Type Poisoning` (while `latencyMs` preserves any injected delay).
5. Pure latency delay (`latencyMs > 0`): `latency`.
6. Active scope matched with zero fault triggered: `NO_FAULT_TRIGGERED`.

In latency mode, a sampled delay is added before proxying; Uniform samples within the jitter bounds, Normal uses a Box–Muller sample centered at the base delay, and Spikes has a 5% probability maximum-jitter branch. These policies simulate degradation on the HTTP request path. Response mutation operates on application bodies: Empty Shell substitutes JSON; Type Poisoning converts numeric and boolean JSON values across root primitives, arrays, and nested objects (preserving special property names such as `__proto__` as own keys without prototype mutation); Unexpected EOF truncates non-empty text and appends an explanatory marker while skipping empty bodies. Null-body responses remain null. Unexpected EOF and Type Poisoning skip compressed bodies and bodies above the 2 MiB read limit. See the [response mutation specification](https://github.com/AndrewWangDev/Panic_Design_Gateway/blob/main/docs/engineering.md#response-mutation).

Source: [Gateway request handler](https://github.com/AndrewWangDev/Panic_Design_Gateway/blob/main/src/index.ts).

## 3. Agent interface and audit correlation

Native MCP uses stateless Streamable HTTP POST `/api/mcp`, Bearer Developer API Key authentication, and an Accept header compatible with JSON and event streams. It exposes six tools, two resources (`panic://specs/fault-matrix` and `panic://tokens/active`) and `chaos_resilience_experiment`.

Mint the token through MCP or REST, then issue a separate gateway request with `X-Chaos-Token`. MCP/REST tokens carry `source="AGENT_API"` and Web Console tokens carry `source="WEB_DASHBOARD"` (legacy tokens without a `source` claim fall back to `DIRECT_DATA_PLANE`). Inspect `X-Chaos-Executed-Fault` and use `tokenId`, `rayId`, `executedAt`, and `statusCode` to correlate an event with the response. Audit log summaries separate `totalInjections` / `todayInjections` (actual executed fault injections only, excluding `TOKEN_MINTED`, `TOKEN_REVOKED`, `PASSTHROUGH`, `PASSTHROUGH_UPSTREAM_ERROR`, `UPSTREAM_ERROR`, and `NO_FAULT_TRIGGERED`) from `totalAuditEvents` (all log rows); `faultCounts` reports actual executed fault dimensions over the recent 500-event window (compound delay+mutation records increment both the mutation strategy and `latency`, with zero inference from `Token.config`). Filtering supports pagination (`page`, `limit`) alongside both exact and grouped fault queries: `?fault=DROP_444` (probabilistic loss hits), `?fault=444` (direct 444 injections), `?fault=502`, `?fault=504`, and `?fault=429` perform exact matches on `injectedFault`, while `?fault=latency` expands to the complete active latency policy family (`latency`, `DROP_444`, `MUTATION:*`, `NO_FAULT_TRIGGERED`, and `UPSTREAM_ERROR`) and `?fault=PASSTHROUGH` expands to `PASSTHROUGH` and `PASSTHROUGH_UPSTREAM_ERROR`. The Gateway queues eligible audit writes asynchronously, up to five per second per token per isolate. Poll for the event and treat a missing record as inconclusive. A write can fail, and legacy database writes may omit newer correlation fields.

## 4. Telemetry and LGPA

`W1` locates the Gateway's reported ingress PoP. `W3` is an approximate target-IP coordinate from the offline GeoIP dataset and is included in Web-issued tokens when available. The probe route uses valid gateway telemetry or the token claim before falling back to local lookup. For CDN and Anycast addresses, interpret `W3` as an IP geolocation estimate. LGPA (Latency-Guided Proximity Arbitration) interpolates a simulated position between valid endpoints using latency proportions and selects from the control plane's 15-candidate topology with geodesic distance and bearing. The Gateway's ingress lookup table covers a separate set of reported Cloudflare colos.

| Quantity | Meaning and limitation |
| :--- | :--- |
| T1 | Differential estimate of the client-to-edge latency component. |
| T2 | Computed injection delay reported by the proxy. |
| T3 | Elapsed time from starting the upstream `fetch()` until it resolves. |
| W2 | Selected candidate location in the simulated topology. |

Source: [`lgpa.ts`](../src/lib/lgpa.ts), [`chaosParams.ts`](../src/lib/chaosParams.ts), [gateway](https://github.com/AndrewWangDev/Panic_Design_Gateway/blob/main/src/index.ts).

### Offline GeoIP lookup

DB-IP City Lite (December 2026) is preprocessed by [`scripts/build-geoip.py`](../scripts/build-geoip.py). The generator retains inclusive address ranges and longitude/latitude pairs, merges adjacent ranges with identical coordinates, splits ranges at prefix boundaries, and stores network-order binary records in gzip-packed shards. `prefixes.json` identifies oversized prefixes recursively subdivided to a 2 MiB uncompressed generation target.

At runtime, [`resolveGeoCoordinates()`](../src/lib/security.ts) validates the IP, selects a shard using its normalized address, reads it using `getCloudflareContext().env.ASSETS.fetch()`, decompresses it and performs a binary search. Successful coordinates are cached for 24 hours, with a 1,000-entry isolate-local cap. Absent, malformed or invalid data returns `null`; the existing LGPA endpoint validation skips interpolation and resets stale baseline state. No external GeoIP API or added runtime dependency is required. Web RUN and AI What-if inherit this telemetry; the latter can apply hypothetical overrides.

| Asset inventory (commit `2b019e3`) | Value |
| :--- | :--- |
| IPv4 / IPv6 shards | 221 / 1,418 |
| Compressed shard total | 68,844,773 bytes (65.66 MiB) |
| Largest compressed shard | 554,003 bytes |
| Subdivided prefixes | 80 |
| Regression reference | `104.21.59.19` → `[-74.1724, 40.7357]` |

A clean checkout includes the generated data in `public/geoip/` along with `metadata.json` and `LICENSE.txt`. Do not commit raw `.mmdb` or `.mmdb.gz` archives. Monthly updates are automated by [`.github/workflows/update-geoip.yml`](../.github/workflows/update-geoip.yml) (scheduled monthly and manually runnable via `workflow_dispatch`), which runs [`scripts/update-geoip.py`](../scripts/update-geoip.py) to fetch the latest DB-IP City Lite release over an allowlisted HTTPS redirect chain, enforce a decompression size cap, verify the unpacked `.mmdb` against DB-IP's published SHA-1 and MD5 checksums (failing closed if checksums are unavailable unless explicitly overridden for historical debugging), rebuild shards in an isolated staging directory via [`scripts/build-geoip.py`](../scripts/build-geoip.py), and run full integrity, coverage, asset-limit, and MMDB differential checks via [`scripts/verify-geoip.py`](../scripts/verify-geoip.py). Any validation failure preserves the existing dataset; successful updates open a reviewable pull request without auto-merging or deploying, and deployed Workers serve the shards packaged with their build.

To regenerate or verify manually:

```bash
python -m pip install maxminddb
python scripts/build-geoip.py /path/to/dbip-city-lite.mmdb
python scripts/verify-geoip.py --mmdb /path/to/dbip-city-lite.mmdb --check-attribution
```

Review the generated files, keep the dataset source/version aligned in [`public/geoip/LICENSE.txt`](../public/geoip/LICENSE.txt) and [`public/geoip/metadata.json`](../public/geoip/metadata.json), require passing CI on the PR, and verify the final OpenNext assets before deploying. [DB-IP](https://db-ip.com/db/download/ip-to-city-lite) data is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), separately from the application license.

### Map asset attribution

The map uses `world-atlas@2.0.2` `countries-110m.json`, bundled unchanged as `public/world-110m.json`. The topology is derived from Natural Earth public-domain data. The [bundled notice](../public/world-110m.LICENSE.txt) includes the World Atlas ISC license and source details.

### AI model attribution

Built with Llama. AI-assisted capabilities use Meta Llama 4 Scout via Cloudflare Workers AI.

## 5. Security and residual risk

| Area | Implementation and boundary |
| :--- | :--- |
| Signing and lifecycle | Dedicated chaos signing key (not a web session key). Validate signature, expiry and token/user revocation state. Missing key fails closed; missing, invalid and revoked tokens are rejected. |
| Outbound destination | Control plane performs preflight and data plane performs target/DNS safety checks, including private/sensitive IP classes, official gateway domains, incoming self-hosted Gateway hostnames, and configured self-domain aliases (`DATA_PLANE_URL`, `GATEWAY_SELF_HOSTS`, `CONTROL_PLANE_URL`). The Workers fetch resolver is not exposed for socket-level IP pinning. DNS answers can change between validation and the connection. |
| Scope | Authorization and destination checks apply before scope evaluation. Valid requests outside the configured scope continue without the selected fault. |
| Proxy hygiene | Strip internal chaos credentials before origin forwarding, do not auto-follow redirects, strip hop-by-hop response headers, disable credential reflection and apply defensive response headers. |

Use only authorized systems and low-frequency, bounded experiments. Redact Developer API keys, JWTs, signed URLs, and personal data before publishing examples, issue reports, or recordings.

### Token revocation

Each Gateway isolate reuses a cached D1 revocation record for less than 5 seconds. The first request at or after the 5-second mark checks D1 again. Only when that read fails may the isolate reuse a cached record less than 60 seconds old. If the read fails and no acceptable cached record is available, the Gateway returns HTTP 503 and rejects the request. A revoked token, deleted account (`githubId IS NULL`), mismatched signing salt, or missing token record returns HTTP 401.

To verify revocation using the Quick Start token, repeat the Gateway request after the nominal cache window with D1 available and check for HTTP 401. An isolate can continue to use an active cached record during a D1 read failure within the fallback window.

### Audit log retention

The Gateway writes audit events asynchronously. Its scheduled cleanup targets logs older than 180 days and runs at most 10 batches of up to 500 rows per invocation. Rows with unparseable timestamps are preserved. Apply the database migrations and configure the Gateway Cron Trigger to enable cleanup. The Gateway sample configuration uses `17 3 * * *` (03:17 UTC daily). The schedule is configurable in Wrangler, and the retention age and batch limits are defaults of the scheduled handler.

## 6. Verification and development

### OpenNext deployment and development

Generate the Prisma client, initialize shared local D1 migrations, and build/preview the Cloudflare Worker with the project's bindings:

```bash
npx prisma generate
npx wrangler d1 migrations apply DB --local --persist-to ../.panic-d1-state
npx opennextjs-cloudflare build
npx opennextjs-cloudflare preview -- --persist-to ../.panic-d1-state --port 8787
```

When running the independent Data Plane Gateway locally alongside the Control Plane, ensure both repositories' `wrangler.toml` files specify the same `database_name` and `database_id`, start the Gateway with the exact same `--persist-to ../.panic-d1-state` path (for example `npx wrangler dev --persist-to ../.panic-d1-state --port 8788`), use the same `CHAOS_JWT_SECRET`, and set `DATA_PLANE_URL="http://127.0.0.1:8788"` in Control Plane `.dev.vars`.

Next.js local development (`npm run dev`) reads `.env` / `.env.local` without Cloudflare Worker runtime bindings, Wrangler and OpenNext preview read `.dev.vars` and `wrangler.toml`, and production deployments (`npm run deploy`) apply `--remote` D1 migrations and Cloudflare Worker secrets. `DATA_PLANE_URL` defaults to `https://gateway.andrewwangdev.com` when unset; an explicitly configured invalid `DATA_PLANE_URL` fails closed across Web RUN, token minting, REST examples, and MCP endpoints instead of silently falling back to the official Gateway. Use the OpenNext preview to exercise the Cloudflare `ASSETS` binding and inspect `.open-next/assets/geoip/` after the build; a standalone Next.js server may lack the binding.

### Database migrations and D1 consistency

- Shared D1 migrations live in [`prisma/migrations/`](../prisma/migrations) and apply cleanly from `0001` through `0005` on a new D1 database. In-place upgrades from pre-quota `0001`-only databases with existing user rows are not supported.
- Multi-statement account mutations (account deletion, global token revocation, and cascade API key rotation) execute via Cloudflare D1 native `DB.batch([...])` so user and token updates commit or roll back atomically.
- Active token occupancy (`active account + unrevoked + unexpired + issuedWithSalt === User.jwtSalt`) is unified across Web, REST, MCP listing, user stats, remaining slots, pre-mint checks, and Gateway validation.
- Account invocation quotas (`30/hour`, `100/day` UTC windows) and concurrent active-token slot caps (`<= 5`) execute as single-statement SQL guards against D1's UTC clock, linearizing concurrent minting against account deletion, global salt rotation, and API key credential generation changes, with window-bound quota refunds.

### Console client behavior

- [Audit Logs polling](../src/lib/auditLogsPoller.ts) schedules the next refresh six seconds after the previous request settles, debounces target host search input, and preserves in-flight requests when returning to a visible tab.
- Clipboard copy actions in the console and [Agent Skills dialog](../src/components/AgentSkillModal.tsx) confirm browser write completion before showing copied feedback, with newer copy attempts superseding earlier state.

### CI results

Run the full control-plane verification suite locally:

```bash
npx prisma generate
npm run lint
npx tsc --noEmit
npm test
python -m unittest tests/test_geoip_scripts.py
```

- Control plane (last published `main` CI): [`db867c8` CI](https://github.com/AndrewWangDev/Panic_Design/actions/runs/51000181205) passed lint, 246 Vitest tests in 20 files, and the production build.
- Data plane (last published `main` CI): [`ed63284` CI](https://github.com/AndrewWangDev/Panic_Design_Gateway/actions/runs/50005877125) passed typechecking and 56 Vitest tests in 3 files.

### GeoIP and map verification

The following checks were recorded for the December 2026 GeoIP release at `2b019e3`.

- GeoIP verification checked interval structure in all 1,639 shards and compared 7,515 IPv4 and 21,763 IPv6 samples with the original MMDB, including interval boundaries and missing data. All sampled lookups matched. All 1,641 GeoIP files in the OpenNext build matched the source assets byte for byte.
- Local OpenNext preview ran RUN and AI What-if with test substitutes for authentication, Turnstile, Gateway and Workers AI. Both modes showed W3 and both LGPA route segments.
- The production dashboard and both sampled shards returned HTTP 200. The SHA-256 hashes of `v4-68.bin` and `v6-2a09.bin` matched the release build.

For production verification, record the actual deployment version, authorized test origin, token hint, request correlation ID, observed HTTP status and revocation outcome. Compare latency mode to a separate 0ms proxy baseline, not just the direct origin or computed T2 header.
