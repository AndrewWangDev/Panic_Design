<div align="center">
  <a href="https://panic.andrewwangdev.com"><img src="docs/readme/hero.svg" alt="panic.design — Inject faults. Observe. Revoke." width="100%" /></a>
  <h1>Reliability starts with a controlled failure.</h1>
  <p><strong>Edge-native chaos engineering for HTTP clients, APIs and AI agents.</strong></p>
  <p>Design an experiment. Route selected requests through the edge. Verify the outcome. Revoke access.</p>
  <p>
    <a href="https://panic.andrewwangdev.com"><strong>Open live console</strong></a> ·
    <a href="#quick-start">Quick start</a> ·
    <a href="#integrate-with-your-agent">MCP &amp; Skill</a> ·
    <a href="https://panic.andrewwangdev.com/docs">API docs</a> ·
    <a href="README_zh.md">简体中文</a>
  </p>
  <a href="https://github.com/AndrewWangDev/Panic_Design/actions/workflows/ci.yml"><img alt="Control plane CI" src="https://github.com/AndrewWangDev/Panic_Design/actions/workflows/ci.yml/badge.svg?branch=main" /></a>
  <a href="https://github.com/AndrewWangDev/Panic_Design_Gateway/actions/workflows/ci.yml"><img alt="Gateway CI" src="https://github.com/AndrewWangDev/Panic_Design_Gateway/actions/workflows/ci.yml/badge.svg?branch=main" /></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/license-MIT-64748b?style=flat-square" /></a>
  <img alt="Cloudflare Workers" src="https://img.shields.io/badge/edge-Cloudflare_Workers-F38020?style=flat-square&amp;logo=cloudflare&amp;logoColor=white" />
</div>

Panic Design is a self-hostable chaos engineering platform for developers testing retries, timeouts, circuit breakers and response validation. Issue an expiring, signed experiment policy and send selected HTTP requests through an independent edge gateway. **No fault-injection agent or SDK needs to be installed inside the target service.**

Unlike host-level chaos tools, Panic Design focuses on the HTTP request path: L4-style degradation is emulated through delay, jitter and observable loss signals; L7 failures and response mutations are applied at the proxy. Traffic that does not pass through the gateway is not affected.

## Why Panic Design?

| Design principle | What it means for you |
| :--- | :--- |
| **Control the experiment** | Target, policy, scope and lifetime travel with the signed token. Start small; revoke the token when finished. |
| **See what happened** | Inspect real gateway responses, request correlation and audit events; explore LGPA topology and AI What-if separately from actual network measurements. |
| **Meet developers where they work** | Use the browser console, native MCP, Agent Skill or REST without installing software in the authorized origin. |
| **Keep the edge independent** | The gateway validates signed policies and shared revocation state without a synchronous control-plane application call for every request. |

## What you can test

| Capability | Faults and policies | Validate |
| :--- | :--- | :--- |
| HTTP failure injection | Synthetic `429`, `502`, `504`, `444` | Retries, circuit breakers, error handling |
| Latency & jitter | Configured delay; Uniform, Normal, Spikes | Timeout budgets and cancellation |
| Observable packet-loss emulation | Probabilistic empty HTTP `444` in latency mode | Loss attribution and retry behavior |
| Payload mutation | Unexpected EOF, Type Poisoning, Empty Shell | Handling malformed, incomplete or unexpected data |
| Scope-aware execution | Global or supported request-metadata filters | Matched versus bypassed requests |

> [!NOTE]
> **Why an HTTP 444 signal?** If the gateway silently dropped a request, a client could not distinguish that injected loss from a request that never reached the gateway or a failed response path. In latency mode, `packetLoss` sets the probability per eligible HTTP request. A hit stops upstream forwarding and returns an empty HTTP 444. Direct `fault="444"` is a separate deterministic policy. A timeout alone is inconclusive; use the response and correlated audit event to verify execution. This emulates loss on the HTTP path, not actual TCP packet drops.

## Quick start

### 1. Configure

Open the [live console](https://panic.andrewwangdev.com) and sign in with GitHub. Choose an authorized HTTPS origin, select `502` with Global scope, and mint a short-lived token. Or use **AI AutoFill** to propose policy parameters from a natural-language instruction; review them before minting.

### 2. Inject and observe

Set `PANIC_TOKEN` securely to the issued chaos JWT in your shell. Send a read-only request to a path available on your authorized origin:

```bash
curl -i -H "X-Chaos-Token: $PANIC_TOKEN" \
  "https://gateway.andrewwangdev.com/health"
```

A valid matching 502 policy returns a synthetic HTTP `502`. Compare with the healthy direct-origin baseline and inspect the `x-panic-*` telemetry, audit entries and RUN visualization. Use **AI What-if** to explore hypothetical changes; a prediction is not evidence of an actual injected request.

### 3. Revoke

Revoke the experiment token in the console. After the nominal cache window, verify that another request is rejected with `401` when revocation state is available. Check that the direct-origin baseline still works. Do not publish the JWT or developer credentials.

[Open the live console →](https://panic.andrewwangdev.com)

## Integrate with your agent

One token lifecycle, three entry points:

| Interface | Best for | Start here |
| :--- | :--- | :--- |
| Web dashboard | Visual exploration, AI-assisted configuration, audit and revocation | [Live console](https://panic.andrewwangdev.com) |
| Native MCP | Discoverable tools and agent-driven experiment orchestration | [MCP endpoint](#native-mcp) |
| REST & Agent Skill | Scriptable workflows and compatible coding agents | [Skill guide](public/SKILL.md) · [API docs](https://panic.andrewwangdev.com/docs) |

### Native MCP

Create a Developer API Key in the console. Configure a client that supports authenticated Streamable HTTP:

| Setting | Value |
| :--- | :--- |
| URL | `https://panic.andrewwangdev.com/api/mcp` |
| Transport | Stateless Streamable HTTP |
| Authorization | `Bearer <developer-api-key>` |
| Accept | `application/json, text/event-stream` |

The server exposes **6 tools, 2 resources and 1 experiment prompt**: check quota, list and mint tokens, query audit logs, revoke one or all tokens, and load `chaos_resilience_experiment`. MCP manages policies; the client must make a separate HTTP request through the gateway to execute an experiment.

<details>
<summary>View MCP tool names</summary>

| Tool | Purpose |
| :--- | :--- |
| `panic_get_quota_status` | Check remaining quota and active slots |
| `panic_list_chaos_tokens` | Inspect token records |
| `panic_mint_chaos_token` | Create an experiment policy |
| `panic_query_audit_logs` | Find correlated execution events |
| `panic_revoke_chaos_token` | Revoke a selected experiment |
| `panic_revoke_all_chaos_tokens` | Revoke all of the account's tokens |

</details>

### REST & Agent Skill

Use the [published Skill](https://panic.andrewwangdev.com/SKILL.md) or call the REST API directly. The Developer API Key authenticates control-plane operations; the issued chaos JWT authenticates gateway traffic.

<details>
<summary>View REST mint example and endpoints</summary>

POST `/api/v1/chaos/tokens` with `Authorization: Bearer <developer-api-key>` and a JSON policy for your own authorized public host:

```json
{
  "targetHost": "api.example.com",
  "fault": "latency",
  "latency": 800,
  "jitter": 0,
  "packetLoss": 0,
  "mutilationStrategy": "None",
  "customTtl": 0.25
}
```

`customTtl` uses hours (`0.25` = 15 minutes). The mint response contains `tokenId` and `jwtToken`. Keep the key and JWT separate.

| Method | Endpoint | Action |
| :--- | :--- | :--- |
| POST | `/api/v1/chaos/tokens` | Mint |
| GET | `/api/v1/chaos/tokens` | List |
| DELETE | `/api/v1/chaos/tokens/:id` | Revoke selected token |
| GET | `/api/user/stats` | Check quota |

</details>

For agent experiments, correlate the actual HTTP response with `tokenId`, `rayId` and execution time. Audit records inherit the mint source (for example `AGENT_API`); do not assume all gateway events have `DIRECT_DATA_PLANE` as their source.

## Architecture

![Panic Design control plane and independent data plane](docs/readme/architecture.svg)

| Plane | Responsibility | Runtime |
| :--- | :--- | :--- |
| **Control plane** (this repository) | Auth, AI configuration, policy validation, token lifecycle, quota, audit UI, REST, MCP | Next.js 16 · OpenNext · Auth.js · Prisma · D1 · Workers AI |
| **[Data plane](https://github.com/AndrewWangDev/Panic_Design_Gateway)** | Token verification, destination safety, scope evaluation, fault injection, proxying and async audit writes | Hono · Cloudflare Workers · D1 |

### Observe the path, not just the response

LGPA (Latency-Guided Proximity Arbitration) uses W1 ingress PoP geometry, W3 target-IP coordinates and latency proportions to model W2, a candidate location from the 15-node simulation topology. It does not steer physical Anycast routes. Actual gateway headers and audit events remain separate from modeled geography.

**Offline GeoIP, built into the control plane.** W3 lookup uses DB-IP City Lite, partitioned into gzip-packed IPv4/IPv6 prefix assets. The existing Workers `ASSETS` binding reads only the relevant shard and performs a binary search; successful coordinates are cached. No runtime third-party GeoIP API or API key is required. Missing coordinates remain unknown rather than being used for LGPA interpolation. CDN / Anycast coordinates are approximate and do not establish physical origin location.

[Read the engineering notes →](docs/engineering.md) · [GeoIP data attribution](public/geoip/LICENSE.txt)

## Designed for controlled experiments

- Dedicated HS256 signing key, expiry, quota and revocation checks; separate developer and chaos credentials.
- Destination preflight and DNS safety checks before forwarding. Workers `fetch()` does not provide socket-level IP pinning; DNS check-to-use risk remains.
- Nominal 5-second revocation cache; only on D1 read failure may cached state younger than 60 seconds be used. These are implementation settings, not global revocation SLAs.
- Asynchronous audit events and a bounded 180-day retention policy, subject to deployed migrations and Cron configuration.

Use only systems you own or are explicitly authorized to test. This is a controlled HTTP experiment proxy, not a host-level network impairment tool.

## Self-hosting

Requires Node.js 22.12+, Cloudflare Workers, D1, Workers AI, GitHub OAuth and Turnstile. The two independently deployed planes share D1 and the dedicated `CHAOS_JWT_SECRET`.

```bash
git clone https://github.com/AndrewWangDev/Panic_Design.git
cd Panic_Design
npm ci
cp wrangler.example.toml wrangler.toml
```

Configure resources, bindings and secrets; apply D1 migrations. For local development, use `.dev.vars` and `npx wrangler d1 migrations apply DB --local`. Run `npm run dev` or `npm run deploy` after configuring the appropriate environment. Use an OpenNext/Workers preview to verify GeoIP `ASSETS` behavior; standalone Next.js may not expose that binding. The generated assets are already included in a normal checkout. Configure your own hostnames and OAuth settings for a fork.

[Configuration example](wrangler.example.toml) · [Gateway setup](https://github.com/AndrewWangDev/Panic_Design_Gateway#self-hosting) · [Engineering guide](docs/engineering.md)

## Engineering & verification

| Repository | Verified regression tests | Evidence |
| :--- | :---: | :--- |
| Control plane | **156 / 156** | [CI at `2b019e3`](https://github.com/AndrewWangDev/Panic_Design/actions/runs/47317543766) |
| Data plane | **50 / 50** | [CI at `a95a0e79`](https://github.com/AndrewWangDev/Panic_Design_Gateway/actions/runs/47049589111) |

Snapshot verified on **2026-12-04**: control-plane lint, 14 test files (11 GeoIP tests), Next.js build and gateway typecheck passed. See [engineering verification](docs/engineering.md#6-verification-and-development) for audit coverage, deployment checks and known boundaries. Local OpenNext preview verified W3 and the two LGPA route segments in RUN and AI What-if. Production checks for the December 2026 GeoIP release verified the dashboard and two deployed shard files.

---

<div align="center">
  <p><strong>Inject faults. Observe the outcome. Revoke the experiment.</strong></p>
  <p><a href="https://panic.andrewwangdev.com"><strong>Open Panic Design →</strong></a> · <a href="https://github.com/AndrewWangDev/Panic_Design_Gateway">Explore the Gateway</a></p>
</div>

[MIT License](LICENSE) · [Privacy](https://panic.andrewwangdev.com/privacy) · [Terms](https://panic.andrewwangdev.com/terms) · Built by [Andrew Wang Dev](https://andrewwangdev.com).

IP Geolocation by [DB-IP](https://db-ip.com), licensed separately under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The bundled data retains IP ranges and coordinates, merges adjacent equal-coordinate intervals and splits them into gzip-packed prefix shards. See [data source and license](public/geoip/LICENSE.txt).
