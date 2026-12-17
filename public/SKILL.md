---
name: panic-design-chaos
description: Simulate network degradation, HTTP errors (502, 504, 429, 444), latency, jitter, and observable Packet Loss signaled by HTTP 444 using Panic Design Cloud Gateway.
---

# Panic Design Chaos Engineering Agent Skill

This skill enables AI coding agents (Codex, Muse, Cursor, Antigravity, Claude Code) to simulate real-world distributed network faults during code development, unit testing, and resilience evaluation.

---

## 1. Prerequisites

Obtain your Developer API Key from the Panic Design web interface:
1. Log in via GitHub at [panic.andrewwangdev.com](https://panic.andrewwangdev.com).
2. Open the user dropdown menu in the top right corner.
3. Click **Developer API Key** -> **Generate Key**.
4. Set the key in your agent's environment:
   ```bash
   export PANIC_DESIGN_API_KEY="pd_live_xxxxxxxxxxxxxxxxxxxxxxxxxxxx"
   ```

---

## 2. Agent Workflow

```
[ AI Agent / Codex ]
        │
        ▼ 1. POST /api/v1/chaos/tokens (Bearer $PANIC_DESIGN_API_KEY)
[ Control Plane: panic.andrewwangdev.com ] ──► Returns signed JWT & tokenId
        │
        ▼ 2. HTTP Request with Header 'X-Chaos-Token: <jwt>'
[ Data Plane: gateway.andrewwangdev.com ]
        │
        ▼ 3. Edge Worker intercepts & executes simulated chaos (502, 504, latency, etc.)
[ Target Upstream Server ]
```

---

## 3. Endpoints Specification

### A. Mint a Chaos Token
- **Endpoint**: `POST https://panic.andrewwangdev.com/api/v1/chaos/tokens`
- **Headers**:
  - `Authorization: Bearer $PANIC_DESIGN_API_KEY`
  - `Content-Type: application/json`
- **Request Body**:
  ```json
  {
    "targetHost": "api.example.com",
    "fault": "502",
    "latency": 0,
    "customTtl": 0.25
  }
  ```
- **Supported Parameters**:
  - `targetHost` *(string, required)*: Authorized upstream hostname or public IP, with an optional port.
  - `fault` *(string, required)*: `'502'` | `'504'` | `'429'` | `'444'` | `'latency'`.
  - `scope` *(string, optional)*: `Global` (default), `Cloud ASNs`, `Cellular`, `Cross-Region`, or `Bots Only`.
  - `latency` *(number, optional)*: Base delay in ms (0–10,000, default 0) for latency mode.
  - `jitter` *(number, optional)*: Jitter in ms (0–10,000, default 0). In latency mode it cannot exceed the base delay.
  - `packetLoss` *(number, optional)*: Probability of simulated loss per eligible HTTP request (0–100%, default 0) in `fault="latency"` mode. A hit stops upstream forwarding and returns HTTP 444 with an empty body.
  - `distribution` *(string, optional)*: `'Uniform'` | `'Normal'` | `'Spikes'`.
  - `mutilationStrategy` *(string, optional)*: `'None'` | `'Unexpected EOF'` | `'Type Poisoning'` | `'Empty Shell'`.
  - `customTtl` *(number, optional)*: Token expiration in hours (0.05 to 2 hours, default 0.25h).

- **Response (200 OK)**:
  ```json
  {
    "success": true,
    "tokenId": "cly1234567890",
    "tokenHint": "eyJhbGci...9qu4",
    "jwtToken": "eyJhbGciOiJIUzI1NiIs...",
    "gatewayUrl": "https://gateway.andrewwangdev.com",
    "expiresAt": "2026-11-16T16:30:00.000Z",
    "activeTokensCount": 1,
    "remainingActiveSlots": 4
  }
  ```

---

### B. Execute Fault Injection via Data Plane
Send your HTTP traffic to the Panic Design Data Plane with the `X-Chaos-Token` header:
```bash
curl -i -H "X-Chaos-Token: $JWT_TOKEN" "https://gateway.andrewwangdev.com/v1/checkout"
```
Use the JWT only in the Gateway request. Keep the Developer API Key and the JWT out of URLs, logs, and shared transcripts.

---

### C. Revoke a Chaos Token
Revoke the experiment token when testing completes. The control plane marks it revoked and frees the active slot. The Gateway can briefly reuse cached revocation state. With D1 available, verify that the token is rejected with HTTP 401 after the nominal cache window.
- **Endpoint**: `DELETE https://panic.andrewwangdev.com/api/v1/chaos/tokens/:id`
- **Headers**: `Authorization: Bearer $PANIC_DESIGN_API_KEY`
- **Response**:
  ```json
  {
    "success": true,
    "message": "Token revoked successfully.",
    "tokenId": "cly1234567890"
  }
  ```

---

### D. List Active Tokens
- **Endpoint**: `GET https://panic.andrewwangdev.com/api/v1/chaos/tokens`
- **Headers**: `Authorization: Bearer $PANIC_DESIGN_API_KEY`

### E. Quota Status & Emergency Kill Switch
- **Quota & Slot Occupancy**: `GET https://panic.andrewwangdev.com/api/user/stats` (`Authorization: Bearer $PANIC_DESIGN_API_KEY`)
- **Revoke All Account Tokens**: `POST https://panic.andrewwangdev.com/api/user/revoke-all` (`Authorization: Bearer $PANIC_DESIGN_API_KEY`)

### F. Native Remote MCP Endpoint (Streamable HTTP)
If your agent client supports MCP natively without shell access, connect directly to:
- **URL**: `https://panic.andrewwangdev.com/api/mcp`
- **Headers**: `Authorization: Bearer $PANIC_DESIGN_API_KEY` and `Accept: application/json, text/event-stream` (non-browser CLI/IDE MCP clients only; browser CORS headers are not exposed)
- **Tools**: `panic_mint_chaos_token`, `panic_list_chaos_tokens`, `panic_revoke_chaos_token`, `panic_revoke_all_chaos_tokens`, `panic_get_quota_status`, `panic_query_audit_logs`.

---

## 4. Agent Error Handling & Best Practices

1. **403 CONCURRENT_CAP_EXCEEDED**:
   - Accounts have a maximum of 5 concurrent active tokens.
   - If this error is returned, call `GET /api/v1/chaos/tokens` to list active tokens, then call `DELETE /api/v1/chaos/tokens/:id` on older tokens before minting a new one.
2. **400 SSRF_DETECTED**:
   - Panic Design enforces dual-stack (A + AAAA) private network protection. Loopback addresses (`127.0.0.1`, `::1`), link-local (`169.254.169.254`), and internal subnets are blocked.
3. **Audit Visibility**:
   - Query `AGENT_API` for Agent API token lifecycle and gateway execution events (gateway execution records inherit the token's mint source and are written asynchronously, subject to per-token limits). Summary `totalInjections` / `todayInjections` count actual executed fault injections only (excluding `TOKEN_MINTED`, `TOKEN_REVOKED`, `PASSTHROUGH`, `PASSTHROUGH_UPSTREAM_ERROR`, `UPSTREAM_ERROR`, and `NO_FAULT_TRIGGERED`), while `totalAuditEvents` reports total log rows and `faultCounts` aggregates actual executed fault dimensions over the recent 500-event window. Search for recorded events in the [Audit Logs Console](https://panic.andrewwangdev.com/logs).
4. **Verify Packet Loss & Executed Outcome**:
   - Inspect the Gateway-owned `X-Chaos-Executed-Fault` response header (upstream-provided `x-panic-*` / `X-Chaos-*` headers are stripped by the Gateway) and correlate with a gateway execution record using `tokenId`, Ray ID (`cf-ray` in the response, `rayId` in the log), `executedAt`, and `statusCode`. Expect `injectedFault="DROP_444"` and `statusCode=444` for a probabilistic loss hit, or `injectedFault="444"` and `statusCode=444` for direct 444. Use exact filters such as `fault="DROP_444"`, `fault="444"`, `fault="502"`, `fault="504"`, or `fault="429"` to isolate a specific outcome; filtering with `fault="latency"` returns the full active latency policy family (`latency`, `DROP_444`, `MUTATION:*`, `NO_FAULT_TRIGGERED`, and `UPSTREAM_ERROR`).
   - Treat a timeout, connection failure, HTTP 000, missing response, or unexecuted request alone as inconclusive.

## 5. Observable Packet Loss Emulation

The gateway intentionally returns an empty HTTP 444 with `X-Chaos-Executed-Fault: DROP_444` (or `444` in direct mode) when the loss policy triggers and stops the request before forwarding it upstream. A silent drop would leave the client unable to distinguish injected loss from a connectivity failure or a request that never reached the gateway. HTTP 444 plus `X-Chaos-Executed-Fault` makes the injected fault observable and supports attribution and auditing.

In `fault="latency"` mode, `packetLoss=0` disables probabilistic loss and `packetLoss=100` triggers loss for every eligible request. The gateway independently samples each eligible HTTP request at intermediate rates, so the observed rate in a finite run can differ from the configured probability. Requests that miss continue through the configured latency, jitter, forwarding, and response handling. Their final status can differ from HTTP 200, and `ChaosLog.injectedFault` records the actual executed outcome (`MUTATION:<strategy>`, `latency`, `NO_FAULT_TRIGGERED`, or `UPSTREAM_ERROR`).

Direct `fault="444"` deterministically returns the same empty HTTP 444 on eligible requests and records `injectedFault="444"`.
