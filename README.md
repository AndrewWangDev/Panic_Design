<div align="center">
  <img src="./logo.png" alt="panic.design logo" width="300" />
  <h1>panic.design | Zero-Intrusion Chaos Gateway</h1>
  <p>
    <a href="https://github.com/AndrewWangDev/panic_design/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT"></a>
    <img src="https://img.shields.io/badge/Edge-Cloudflare_Workers-F38020?logo=cloudflare&logoColor=white" alt="Cloudflare Workers">
    <img src="https://img.shields.io/badge/Next.js-16-black?logo=next.js&logoColor=white" alt="Next.js 16">
    <img src="https://img.shields.io/badge/Framework-Hono_v4-E36002" alt="Hono v4">
    <img src="https://img.shields.io/badge/Auth-NextAuth-000000" alt="Next Auth">
    <img src="https://img.shields.io/badge/Map-topojson--client-green" alt="topojson-client">
  </p>
</div>

---

## ⚡ Core Features

### 🧠 Intent-Driven AIOps
Say goodbye to tedious YAML configurations. Powered by the logical deduction capabilities of the **Llama 4 Scout 17B (MoE)** model, simply input your intent in natural language (e.g., *"Simulate trans-Pacific cable congestion"*), and our AI Copilot will automatically:
1. Deduce the physical routing trajectory and trigger logical validations (Simulated Routing).
2. Generate deterministic edge chaos injection parameters (Auto-fill Chaos Parameters).
3. Measure and predict the negative impact of these simulated external environment changes on your enterprise Service Level Objectives (SLOs) without executing a real injection.

### ☠️ L4/L7 Mutilation Engine
Achieve true **Zero-Intrusion fault injection** at the Cloudflare edge. Neither clients nor servers need to install any Agent SDKs:
- **L4 Transport Layer Degradation**: Supports precise packet loss, absolute latency (Base Latency), and network jitter (Distributions: Uniform, Spikes, and Normal where $L + (J/5)Z$ yields ~99.7% density within $\pm 0.6 J$ and falls back to base latency $L$ outside $\pm J$).
- **L7 Application Layer Mutilation**: Supports 429/444/502/504 status code overwrites, Type Poisoning, Empty Shell responses, and Unexpected EOF truncations.

### 🌍 Global Spatial Sandbox
Powered by our **LGPA (Latency-Guided Proximity Arbitration)** heuristic engine, we visualize physical node spatial drift and network degradation trajectories in real-time on a 3D SVG World Map.
Using spherical trigonometry (Haversine great-circle distance) and forward geodesic azimuth vector alignment across the Control Plane's curated `EDGE_TOPOLOGY` simulation set (15 Tier-1 candidate PoPs, decoupled from the Data Plane's broader 61-entry ingress PoP lookup table), LGPA deterministically computes an optimal simulated interception node along the packet flight path (visualizing simulation geometry without steering Cloudflare's actual Anycast routing). By clearly dissecting latency into `T1` (differential Client-to-Edge estimate), `T2` (Edge Injection Delay), and `T3` (measured Edge-to-Origin RTT), we deliver an intuitive visual animation that puts an end to blind, black-box fault injections.

### 💻 Immersive SRE Console
Features a cyberpunk-style interactive terminal that prints edge interception logs and AI arbitration chain-of-thought processes in real-time. Combined with multi-dimensional quota and usage statistics panels, it enables precise control over the distribution and bounded revocation (5s nominal / 60s degraded SWR) of JWT Chaos Tokens.

---

## 🏗 Architecture

panic.design utilizes a completely **Control Plane & Data Plane separated**, cloud-native architecture:

```text
[ External Client ]  ◄─────►  [ panic.design Edge Gateway ]  ◄─────►  [ Target Host ]
    (W1 Ingress)                 (Global W2 Proxy Nodes)                (Upstream)
```

- **Control Plane ([panic_design](https://github.com/AndrewWangDev/panic_design))**:
  Built with Next.js 16 App Router, OpenNext for Cloudflare Workers, NextAuth v5, and Prisma ORM on Cloudflare D1. It manages developer authentication, token quotas, zero-trust cryptographic signing, and AIOps prompt deduction powered by Cloudflare Workers AI (`@cf/meta/llama-4-scout-17b-16e-instruct`).
- **Data Plane ([Panic_Design_Gateway](https://github.com/AndrewWangDev/Panic_Design_Gateway))**:
  An independent, open-source high-performance reverse proxy built on **Hono v4**. Deployed across Cloudflare's 300+ global edge locations, it implements a **dual-layer hybrid verification architecture**:
  1. **Fast-Path Cryptographic Filtering**: Verifies JWT HS256 signatures, user salts, and expiration in memory (< 1ms) with zero database roundtrips.
  2. **Consistent State Synchronization (Edge D1)**: Performs bounded eventual token revocation checks (5s nominal micro-cache, up to 60s degraded SWR fallback under database outage) and records asynchronous telemetry logs via `executionCtx.waitUntil`, avoiding blocking D1 audit writes on the proxy response critical path.

---

## 🛡️ Security Model, SLA & Residual Risk Profile

### 1. Token Revocation Consistency (SEC-02)
- **Architecture**: Bounded Eventual Consistency.
- **SLA**: Nominal revocation window is **<= 5,000ms** (enforced via edge isolate in-memory micro-cache). Under transient D1 lock contention or upstream database brownout, a graceful **60-second Stale-While-Revalidate (SWR)** fallback preserves gateway forwarding availability while failing closed upon subsequent expiration.

### 2. Outbound Network & DNS Rebinding Model (SEC-01)
- **Multi-Layer Defense**:
  - Control plane performs pre-flight DNS (DoH A + AAAA) SSRF checks before minting tokens.
  - Gateway data plane performs secondary edge DoH validation against RFC 1918, link-local, loopback, and cloud metadata endpoints prior to proxying.
  - Cloudflare edge network enforces platform-level outbound firewall blocks on private and sensitive destinations.
- **Residual Risk Disclosure**: Under the Cloudflare Workers Serverless execution environment, `fetch()` establishes outbound TCP/TLS connections via the platform's proprietary resolution engine without exposing socket-level IP pinning. A theoretical sub-millisecond TOCTOU window remains if an attacker controls an authoritative nameserver with TTL=0. This is documented as an inherent Serverless architecture boundary.

### 3. Telemetry Semantics & Metrics Precision (DATA-01, DATA-02)
- **W1 (Client Ingress PoP)**: Reflects the Cloudflare Anycast edge data center (PoP) coordinates where the client's packet first entered the edge network (`x-panic-w1`, or `unknown` if unmapped), rather than the client host's physical GPS coordinates.
- **T1 & T3 Latency**: `T3` is measured directly around the Data Plane upstream `fetch()`, while single-direction `T1` (client-to-edge) is estimated from differential telemetry without requiring hardware clock synchronization.

### 4. Privacy, Pseudonymization & Retention (PRIV-01)
- **Pseudonymization & 180-Day Retention**: Account deletion permanently scrubs active PII from the `User` identity store and invalidates active sessions/tokens under the bounded revocation SLA above. Historical fault injection logs in `ChaosLog` are stored under detached UUID identifiers without active identity linkage, retained for **180 days**, and automatically purged by a daily Data Plane Cron job (`17 3 * * *`) in bounded batches (500 rows/batch, up to 10 batches / 5,000 rows per run; larger backlogs drain across consecutive daily runs).

---

## 🚀 Getting Started

### Prerequisites
- Node.js >= 22.12.0 (v22 LTS+)
- Cloudflare Account & `wrangler` CLI (v4.95+)
- GitHub OAuth App (for Control Plane login)

### Deployment

#### 1. Control Plane Setup (`panic_design`)
1. Clone this repository: `git clone https://github.com/AndrewWangDev/panic_design.git`
2. Configure `.dev.vars` (or Cloudflare Worker secrets via `wrangler secret put`): `AUTH_SECRET`, `CHAOS_JWT_SECRET`, `AUTH_CLIENT_ID`, `AUTH_CLIENT_SECRET`, `TURNSTILE_SECRET_KEY`.
3. Initialize or apply local D1 schema migrations: `npx wrangler d1 migrations apply DB --local` (or `npx wrangler d1 migrations apply DB --remote` for production).
4. Run locally: `npm run dev` or deploy via `npm run build && npx wrangler deploy`.

#### 2. Data Plane Setup (`Panic_Design_Gateway`)
1. Clone the Data Plane repository: `git clone https://github.com/AndrewWangDev/Panic_Design_Gateway.git`
2. Configure `.dev.vars` / secrets with matching `CHAOS_JWT_SECRET`, and bind the shared D1 database (`panic_design`) in `wrangler.toml`.
3. Deploy the gateway Worker: `npx wrangler deploy`.

---

## 💥 Zero-Intrusion Demo

The following example demonstrates the extreme transparency of the Data Plane when we inject **Traffic Degradation (Latency)** + **Payload Mutilation (Unexpected EOF)** into HTTP traffic:

```bash
$ export PANIC_TOKEN="eyJhbG...9qu4MA"
$ curl -i "https://gateway.andrewwangdev.com/?token=$PANIC_TOKEN"

HTTP/1.1 200 OK
Date: Tue, 09 Jun 2026 06:14:15 GMT
Content-Type: text/html; charset=UTF-8
Transfer-Encoding: chunked
Connection: keep-alive
CF-Ray: a08dfeb1b9940d77-LAX
CF-Cache-Status: HIT
Age: 45
Cache-Control: public, max-age=43200
Last-Modified: Tue, 09 Jun 2026 01:36:29 GMT
Server: cloudflare
Vary: Origin, Accept-Encoding
Via: 2.0 heroku-router
X-Powered-By: Express           <-- [Transparent] The actual framework header of the upstream app
X-Ratelimit-Limit: 1000         <-- [Transparent] The real upstream rate-limiting rules
X-Ratelimit-Remaining: 996
X-Ratelimit-Reset: 1780985615

# ===== panic.design Edge Telemetry Headers Below ===== #
x-panic-colo: LAX               
# [Explanation] The Cloudflare datacenter code (PoP) where the Data Plane proxy executed.

x-panic-t2: 997                 
# [Explanation] The exact latency in milliseconds consumed to execute the chaos injection (Traffic Degradation).

x-panic-t3: 20                  
# [Explanation] The measured RTT in milliseconds from the Data Plane to the upstream origin (W3).

x-panic-w1: -118.2437,34.0522   
# [Explanation] Longitude,latitude of the Cloudflare ingress PoP resolved from the request (or "unknown" when unmapped).
# Represents edge ingress PoP geometry for LGPA telemetry rather than raw browser/client GPS coordinates.

x-panic-w3: 0,0                 
# [Explanation] Origin coordinates embedded in the Chaos Token at issuance (or "0,0" sentinel when unset/omitted
# on standalone tokens to avoid runtime DNS geolocation lookups on the Data Plane critical path).

Strict-Transport-Security: max-age=2592000
Speculation-Rules: "/cdn-cgi/speculation"
alt-svc: h3=":443"; ma=86400

<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
......
<p><strong>Note

... [ERR_TCP_RESET: CONNECTION_DROPPED_BY_PEER] 
# [Explanation] The exact Payload truncation point forcibly generated by the Data Plane based on the Unexpected EOF strategy.

<script>(function(){function c(){var b=a.contentDocument||... // Cloudflare Bot Challenge 
# [Note] The trailing <script> appended after the truncation is the challenge code injected by Cloudflare's external
# edge infrastructure. This demonstrates transparent proxy passthrough of edge challenge artifacts without payload interference.
```

---

## 🏆 Notice


Our goal is to explore the ultimate possibilities of Serverless computing and AIOps in next-generation network Chaos Engineering.
**Please DO NOT use this tool for malicious attacks or unauthorized DDoS simulations.** 

### 📄 Legal & Privacy
By using `panic.design`, you acknowledge and agree to our terms.
- **Privacy Policy**: [https://panic.andrewwangdev.com/privacy](https://panic.andrewwangdev.com/privacy)
- **Terms of Service**: [https://panic.andrewwangdev.com/terms](https://panic.andrewwangdev.com/terms)

Built with 🔥 by Andrew Wang Dev
