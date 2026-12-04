# Panic Design engineering notes

[Product overview](../README.md) · [简体中文](engineering.zh-CN.md) · [Gateway source](https://github.com/AndrewWangDev/Panic_Design_Gateway) · [Agent Skill](../public/SKILL.md)

Implementation snapshot: control plane [`2b019e3`](https://github.com/AndrewWangDev/Panic_Design/tree/2b019e3c7d2e9a57fab8aa56925386725b292ff6), data plane [`a95a0e79`](https://github.com/AndrewWangDev/Panic_Design_Gateway/tree/a95a0e79bb33fd59785bd7c4a5dc6009bae2aaf3). Descriptions below are implementation contracts, not production SLA measurements.

## 1. Independent planes

![Panic Design architecture](readme/architecture.svg)

The control plane is Next.js/OpenNext with Auth.js, Prisma and Cloudflare bindings. A validated AI AutoFill request uses Workers AI to propose experiment settings, not to execute network traffic. Users review the result, then mint an expiring signed policy. The control plane's Web, REST and MCP surfaces share the token lifecycle and quota model.

The data plane is a Hono Worker. It consumes the policy through a dedicated chaos JWT carried by the caller, verifies it using HS256, checks target safety and D1-backed revocation, evaluates request scope, and injects the selected behavior or proxies the request. It does not need a synchronous control-plane application call on the request path. Both planes use the same D1 state, not a separate consensus system.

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
| Active tokens | Up to 5 per user under the current quota contract |

Web AutoFill normalizes integer minutes; the Web mint path accepts canonical `ttlSeconds` and validates conflicting legacy hour values. Agent mint uses `customTtl` in hours. In non-latency modes the latency-only policy fields do not imply additional network faults.

Sources: [`chaosParams.ts`](../src/lib/chaosParams.ts), [`chaosTokens.ts`](../src/lib/services/chaosTokens.ts), [`server.ts`](../src/lib/mcp/server.ts).

### Injection semantics

Synthetic status faults return HTTP responses without requiring a real upstream failure. Direct `fault="444"` and a sampled drop in `fault="latency"` both stop upstream forwarding and return an empty HTTP 444. The response is intentional: without it, a request lost before reaching the gateway and a deliberate silent drop at the gateway can be indistinguishable from the client alone. A timeout or missing response is therefore inconclusive without independent audit evidence. With valid, scope-matching requests, `packetLoss=0` never selects the drop branch, `packetLoss=100` always selects it, and intermediate values are probabilistic, not exact finite-sample ratios. A miss continues through normal policy and upstream processing, not necessarily HTTP 200. Audit records distinguish direct `injectedFault="444"` from sampled drops with `injectedFault="latency"`, `statusCode=444`. Correlate token ID, Ray ID and execution time rather than filtering all drops by fault `444`. In latency mode, a sampled delay is added before proxying; Uniform samples within the jitter bounds, Normal uses a Box–Muller sample centered at the base delay, and Spikes has a low-probability maximum-jitter branch. These are simulated response-path behaviors, not OS-level traffic shaping. Response mutation operates on application bodies: Empty Shell substitutes JSON, Type Poisoning modifies compatible JSON values, and Unexpected EOF truncates text and adds an explanatory marker. Null-body responses remain null; compressed or oversized bodies can bypass mutation. The text-mutation reader is bounded to 2 MiB.

Source: [gateway implementation at `a95a0e79`](https://github.com/AndrewWangDev/Panic_Design_Gateway/blob/a95a0e79bb33fd59785bd7c4a5dc6009bae2aaf3/src/index.ts).

## 3. Agent interface and audit correlation

Native MCP uses stateless Streamable HTTP POST `/api/mcp`, Bearer Developer API Key authentication, and an Accept header compatible with JSON and event streams. It exposes six tools, two resources (`panic://specs/fault-matrix` and `panic://tokens/active`) and `chaos_resilience_experiment`.

The MCP or REST tool mints the token. The client issues a separate HTTP request with `X-Chaos-Token` to the gateway. Logs for MCP/REST-issued tokens inherit `AGENT_API` unless the token uses another source; `DIRECT_DATA_PLANE` is not a mandatory filter for agent experiments. Filter by target/fault and correlate `tokenId`, `rayId` and execution time. The audit write is asynchronous; absence from the first query is not proof that a request never executed.

## 4. Telemetry and LGPA

`W1` is ingress PoP geometry, not user GPS. `W3` is an approximate target-IP coordinate pair obtained from the offline GeoIP dataset and recorded in a Web-issued token when available. The probe route first uses valid gateway telemetry or the token claim, then falls back to local lookup. An unset gateway sentinel is not a real location. GeoIP for CDN / Anycast IPs does not identify the physical origin or prove which PoP served the request. LGPA (Latency-Guided Proximity Arbitration) interpolates a simulated position between valid endpoints using latency proportions and selects from the control plane's 15-candidate topology with geodesic distance and bearing logic. A wider ingress lookup table on the gateway describes real reported ingress colos, not additional LGPA simulation candidates.

| Quantity | Meaning and limitation |
| :--- | :--- |
| T1 | Client-to-edge component estimated by differential telemetry; not synchronized one-way hardware timing. |
| T2 | Computed injection delay reported by the proxy; not an independent wall-clock measurement. |
| T3 | Elapsed time around upstream `fetch()`, not a complete streaming body-transfer duration. |
| W2 | Simulated candidate location; no physical Anycast rerouting is performed. |

Source: [`lgpa.ts`](../src/lib/lgpa.ts), [`chaosParams.ts`](../src/lib/chaosParams.ts), [gateway](https://github.com/AndrewWangDev/Panic_Design_Gateway/blob/a95a0e79bb33fd59785bd7c4a5dc6009bae2aaf3/src/index.ts).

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

A clean checkout includes the generated data in `public/geoip/`. Do not commit the raw MMDB. To regenerate manually with a separately downloaded City Lite MMDB:

```bash
python -m pip install maxminddb
python scripts/build-geoip.py /path/to/dbip-city-lite.mmdb
```

Review the generated files, update the dataset source/version in [`public/geoip/LICENSE.txt`](../public/geoip/LICENSE.txt), run differential and regression checks, and verify the final OpenNext assets before deploying. Dataset updates currently use the manual workflow above. [DB-IP](https://db-ip.com/db/download/ip-to-city-lite) data is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), separately from the application license.

## 5. Security and residual risk

| Area | Implementation and boundary |
| :--- | :--- |
| Signing and lifecycle | Dedicated chaos signing key (not a web session key). Validate signature, expiry and token/user revocation state. Missing key fails closed; missing, invalid and revoked tokens are rejected. |
| Outbound destination | Control plane performs preflight and data plane performs target/DNS safety checks, including private and sensitive IP classes. The Workers fetch resolver is not exposed for socket-level IP pinning; the check-to-use DNS boundary remains. |
| Scope | Unsupported or unmatched scoped request conditions are not authorization bypasses: valid policy and target checks still precede injection evaluation. The non-matching path forwards without the selected injection. |
| Proxy hygiene | Strip internal chaos credentials before origin forwarding, do not auto-follow redirects, strip hop-by-hop response headers, disable credential reflection and apply defensive response headers. |

Use only authorized systems and low-frequency, bounded experiments. Never include developer API keys, JWTs, signed URLs or user identity in a README, issue or demo recording. The project does not guarantee that upstream DNS, TLS or response timing is deterministic. No compliance certification or global availability/performance SLA is asserted.

### Token revocation

Each Gateway isolate reuses a cached D1 revocation record for less than 5 seconds. The first request at or after the 5-second mark checks D1 again. Only when that read fails may the isolate reuse a cached record less than 60 seconds old. If the read fails and no acceptable cached record is available, the Gateway returns HTTP 503 and rejects the request. A revoked token, a mismatched signing salt or a missing token record returns HTTP 401.

To verify revocation using the Quick Start token, repeat the Gateway request after the nominal cache window with D1 available and check for HTTP 401. An isolate can continue to use an active cached record during a D1 read failure within the fallback window.

### Audit log retention

The Gateway writes audit events asynchronously. Its scheduled cleanup targets logs older than 180 days and runs at most 10 batches of up to 500 rows per invocation. Rows with unparseable timestamps are preserved. Apply the database migrations and configure the Gateway Cron Trigger to enable cleanup. The Gateway sample configuration uses `17 3 * * *` (03:17 UTC daily). The schedule is configurable in Wrangler, and the retention age and batch limits are defaults of the scheduled handler.

## 6. Verification and development

### OpenNext deployment and development

Build and run the local Cloudflare Worker preview with the project's bindings:

```bash
npx opennextjs-cloudflare build
npx opennextjs-cloudflare preview
```

Use this preview to exercise the Cloudflare `ASSETS` binding and inspect `.open-next/assets/geoip/` after the build. A standalone Next.js server may lack the binding.

### CI results

Run `npm run lint`, `npm test` and `npm run build` from the control-plane checkout.

- Control plane: [`8bbc82d` CI](https://github.com/AndrewWangDev/Panic_Design/actions/runs/47328226685) passed lint, 156 tests in 14 files (including 11 offline GeoIP cases), and the production build.
- Data plane: [`c928f47` CI](https://github.com/AndrewWangDev/Panic_Design_Gateway/actions/runs/47329829887) passed typechecking and all 50 tests.

### GeoIP and map verification

The following checks were recorded for the December 2026 GeoIP release at `2b019e3`.

- GeoIP verification checked interval structure in all 1,639 shards and compared 7,515 IPv4 and 21,763 IPv6 samples with the original MMDB, including interval boundaries and missing data. All sampled lookups matched. All 1,641 GeoIP files in the OpenNext build matched the source assets byte for byte.
- Local OpenNext preview ran RUN and AI What-if with test substitutes for authentication, Turnstile, Gateway and Workers AI. Both modes showed W3 and both LGPA route segments.
- The production dashboard and both sampled shards returned HTTP 200. The SHA-256 hashes of `v4-68.bin` and `v6-2a09.bin` matched the release build.

For production verification, record the actual deployment version, authorized test origin, token hint, request correlation ID, observed HTTP status and revocation outcome. Compare latency mode to a separate 0ms proxy baseline, not just the direct origin or computed T2 header.

[Prior README snapshot](https://github.com/AndrewWangDev/Panic_Design/blob/7893b352ddbe472d13526c1d8d00d4bb993f57b0/README.md) is retained for historical context. Its legacy transport-level claims and latency descriptions should not be carried forward as actual implementation guarantees.
