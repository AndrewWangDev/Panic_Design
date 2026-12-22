<div align="center">
  <a href="https://panic.andrewwangdev.com"><img src="docs/readme/hero.svg" alt="Panic Design — Inject faults. Observe. Revoke." width="100%" /></a>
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

On the HTTP request path, the gateway emulates L4-style degradation through delay, jitter and observable loss signals and applies L7 failures and response mutations. Experiments affect only traffic sent through the gateway.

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
> **Why an HTTP 444 signal?** If the gateway silently dropped a request, a client could not distinguish that injected loss from a request that never reached the gateway or a failed response path. In latency mode, `packetLoss` sets the probability per eligible HTTP request. A hit stops upstream forwarding, returns an empty HTTP 444 with `X-Chaos-Executed-Fault: DROP_444`, and records `injectedFault="DROP_444"`. Direct `fault="444"` is a separate deterministic policy (`X-Chaos-Executed-Fault: 444` / `injectedFault="444"`). A timeout alone is inconclusive; use the `X-Chaos-Executed-Fault` header and correlated audit event to verify execution. This emulates loss on the HTTP path, not actual TCP packet drops.

## Quick start

### 1. Configure

Open the [live console](https://panic.andrewwangdev.com) and sign in with GitHub. Choose an authorized HTTPS origin, select `502` with Global scope, and mint a short-lived token. Or use **AI AutoFill** to propose policy parameters from a natural-language instruction; review them before minting.

### 2. Inject and observe

Set `PANIC_TOKEN` securely to the issued chaos JWT in your shell. Send a read-only request to a path available on your authorized origin:

```bash
curl -i -H "X-Chaos-Token: $PANIC_TOKEN" \
  "https://gateway.andrewwangdev.com/health"
```

A valid matching 502 policy returns a synthetic HTTP `502` with `X-Chaos-Executed-Fault: 502`. Use the healthy direct-origin response as a baseline and inspect `X-Chaos-Executed-Fault`, `x-panic-*` telemetry, audit entries and RUN visualization. Compare live experiment results and explore hypothetical scenarios with AI What-if.

### 3. Revoke

Revoke the experiment token and verify that subsequent gateway requests are rejected. Check that the direct-origin baseline still works. Keep the JWT and developer credentials private. [Revocation behavior](docs/engineering.md#token-revocation)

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

Correlate experiment responses with structured audit events using token ID, Ray ID, and execution time.

## Architecture

![Panic Design control plane and independent data plane](docs/readme/architecture.svg)

| Plane | Responsibility | Runtime |
| :--- | :--- | :--- |
| **Control plane** (this repository) | Auth, AI configuration, policy validation, token lifecycle, quota, audit UI, REST, MCP | Next.js 16 · OpenNext · Auth.js · Prisma · D1 · Workers AI |
| **[Data plane](https://github.com/AndrewWangDev/Panic_Design_Gateway)** | Token verification, destination safety, scope evaluation, fault injection, proxying and async audit writes | Hono · Cloudflare Workers · D1 |

### Explore modeled network paths

LGPA models latency-aware network scenarios using ingress PoP geometry, target-IP coordinates, and a 15-node simulation topology.

Offline IPv4 and IPv6 geolocation with compressed prefix indexes, on-demand binary search, and coordinate caching.

[Read the engineering notes →](docs/engineering.md) · [GeoIP data attribution](public/geoip/LICENSE.txt)

## Designed for controlled experiments

- Dedicated HS256 signing key, token expiry and quotas. Developer credentials and experiment tokens are separate.
- Destination validation and DNS safety checks before upstream forwarding. [Security model](docs/engineering.md#5-security-and-residual-risk)
- Distributed token revocation with bounded caching and fail-closed safeguards. [Revocation behavior](docs/engineering.md#token-revocation)
- Asynchronous audit logging with a configurable retention schedule. [Retention policy](docs/engineering.md#audit-log-retention)

Purpose-built for controlled, HTTP-level resilience experiments. Use only systems you own or are explicitly authorized to test.

## Self-hosting

Requires Node.js 22.19+, Cloudflare Workers, D1, Workers AI, GitHub OAuth and Turnstile. The two independently deployed planes share D1 and the dedicated `CHAOS_JWT_SECRET`.

```bash
git clone https://github.com/AndrewWangDev/Panic_Design.git
cd Panic_Design
npm ci
npx prisma generate
cp wrangler.example.toml wrangler.toml
cp .env.example .env         # Next.js local dev (`npm run dev`)
cp .env.example .dev.vars    # OpenNext / Wrangler local preview
```

Configure resources, bindings, and secrets in `wrangler.toml` and `.env` / `.dev.vars`. To run both independent Workers locally against the **same local D1 database**, set the exact same `database_name` and `database_id` in both repositories' `wrangler.toml` files, pass a shared `--persist-to` directory (for example `../.panic-d1-state`) to migrations and both Worker processes, and point `DATA_PLANE_URL` at your local Gateway (`http://127.0.0.1:8788`):

```bash
# 1. Apply migrations (0001–0005) into the shared local D1 directory
npx wrangler d1 migrations apply DB --local --persist-to ../.panic-d1-state

# 2. Build and preview the Control Plane Worker with Cloudflare bindings (port 8787)
npx opennextjs-cloudflare build
npx opennextjs-cloudflare preview -- --persist-to ../.panic-d1-state --port 8787
```

Then start the independent [Gateway repository](https://github.com/AndrewWangDev/Panic_Design_Gateway#self-hosting) with the same shared directory (`npx wrangler dev --persist-to ../.panic-d1-state --port 8788`) and matching `CHAOS_JWT_SECRET`.

Execution modes:
- **Next.js UI development (`npm run dev`)**: reads `.env` / `.env.local` for fast frontend iteration; does not run inside the Cloudflare Workerd runtime.
- **OpenNext / Workerd local preview (`npx opennextjs-cloudflare preview`)**: reads `.dev.vars` and `wrangler.toml`, exercising D1, `ASSETS`, and Workers AI bindings locally.
- **Production deployment (`npm run deploy`)**: applies migrations with `--remote`, configures Cloudflare Worker secrets via `wrangler secret put`, and deploys to Cloudflare Workers.

Clean D1 initialization from `0001` through `0005` is supported (in-place upgrades from pre-quota `0001`-only databases with existing user rows are not supported). Leaving `DATA_PLANE_URL` unset uses `https://gateway.andrewwangdev.com`; an explicitly configured invalid `DATA_PLANE_URL` fails closed instead of routing tokens to the official Gateway. Set optional `GATEWAY_SELF_HOSTS` to block custom self-hosted Gateway aliases from target forwarding. Generated GeoIP shards are already bundled in a clean checkout. Configure your own hostnames and OAuth callback URLs for a fork.

[Configuration example](wrangler.example.toml) · [Gateway setup](https://github.com/AndrewWangDev/Panic_Design_Gateway#self-hosting) · [OpenNext deployment and development](docs/engineering.md#opennext-deployment-and-development)

## Engineering & verification

Reproduce local verification from a clean checkout:

```bash
npx prisma generate
npm run lint
npx tsc --noEmit
npm test
python -m unittest tests/test_geoip_scripts.py
```

| Repository | Last published `main` CI | Live workflow |
| :--- | :--- | :--- |
| Control plane | **246 / 246** Vitest + lint + build at [`db867c8`](https://github.com/AndrewWangDev/Panic_Design/actions/runs/51000181205) | [CI workflow](https://github.com/AndrewWangDev/Panic_Design/actions/workflows/ci.yml) |
| Data plane | **56 / 56** Vitest + typecheck at [`ed63284`](https://github.com/AndrewWangDev/Panic_Design_Gateway/actions/runs/50005877125) | [CI workflow](https://github.com/AndrewWangDev/Panic_Design_Gateway/actions/workflows/ci.yml) |

Explore the [engineering documentation](docs/engineering.md#6-verification-and-development) for implementation details and verification results.

AI What-if returns a concise scenario summary and keeps the RUN map coordinates for nodes that stay in place. What-if and AutoFill expose request-stage durations through `Server-Timing`. The [bilingual Workers AI timing comparison](docs/aiops-latency.md) follows both API requests through validated responses.

---

<div align="center">
  <p><strong>Inject faults. Observe the outcome. Revoke the experiment.</strong></p>
  <p><a href="https://panic.andrewwangdev.com"><strong>Open Panic Design →</strong></a> · <a href="https://github.com/AndrewWangDev/Panic_Design_Gateway">Explore the Gateway</a></p>
</div>

[MIT License](LICENSE) · [Privacy](https://panic.andrewwangdev.com/privacy) · [Terms](https://panic.andrewwangdev.com/terms) · Built by [Andrew Wang Dev](https://andrewwangdev.com).

IP Geolocation by [DB-IP](https://db-ip.com), licensed separately under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The bundled dataset has been transformed from the original DB-IP data. See [data source and license](public/geoip/LICENSE.txt). [World Atlas map notice](public/world-110m.LICENSE.txt).
