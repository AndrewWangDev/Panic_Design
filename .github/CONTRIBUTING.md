# Contributing to Panic Design

Thank you for your interest in contributing to **Panic Design**!

Panic Design is an open-source platform for controlled HTTP-level resilience experiments, built on Cloudflare Workers, Next.js, OpenNext, and Hono. We welcome contributions ranging from bug fixes and algorithm optimizations to new fault injection patterns and documentation enhancements.

---

## Architecture Overview

Before making changes, it is helpful to understand our dual-plane decoupled architecture:

```text
[ Client ] ──► [ Panic Design Data Plane (Hono) ] ──► [ Target Upstream Host ]
                      ▲ (Shared D1 and chaos signing key)
                      │
           [ Panic Design Control Plane (Next.js) ]
           - AI AutoFill and What-if (Workers AI)
           - Quota & Token Management (Prisma D1 + Atomic D1 Batch & SQL Guards)
           - LGPA Spatial Sandbox & Interactive Console
```

* **Control Plane (`Panic_Design`)**: Next.js App Router running on Cloudflare Workers via OpenNext. Handles developer authentication (NextAuth v5), token minting, quota rate limits, and AI-assisted experiment configuration.
* **Data Plane (`Panic_Design_Gateway`)**: Hono Worker that validates signed experiment policies, checks destinations and revocation, and injects the selected fault or proxies the request.

---

## Local Development Setup

### Prerequisites

* **Node.js**: `22.19+` (LTS recommended)
* **npm**: `v10.x` or later
* **Cloudflare Wrangler CLI**: use the version installed by `npm ci`
* **Git**: Installed and configured

### 1. Clone & Install

```bash
git clone https://github.com/AndrewWangDev/Panic_Design.git
cd Panic_Design
npm ci
```

### 2. Configure Environment

Copy the starter configuration templates:

```bash
cp wrangler.example.toml wrangler.toml
cp .env.example .env         # Next.js local dev (`npm run dev`)
cp .env.example .dev.vars    # OpenNext / Wrangler local preview
```

Populate `.env` (or `.env.local`) for local Next.js runs and `.dev.vars` for OpenNext/Wrangler local preview based on [`.env.example`](../.env.example):

```env
AUTH_SECRET="your-32-byte-hex-random-secret"
AUTH_CLIENT_ID="your-github-oauth-client-id"
AUTH_CLIENT_SECRET="your-github-oauth-client-secret"
TURNSTILE_SECRET_KEY="1x0000000000000000000000000000000AA"
NEXT_PUBLIC_TURNSTILE_SITE_KEY="your-cloudflare-turnstile-site-key"
CHAOS_JWT_SECRET="your-32-byte-hex-token-signing-secret"
```

> `AUTH_SECRET` secures control-plane sessions. Generate a separate `CHAOS_JWT_SECRET` for signing experiment tokens and configure the same signing key on the Gateway. Keep `.dev.vars`, `.env.local`, and all credentials private.

### 3. Initialize Local D1 Database

```bash
npx prisma generate
npx wrangler d1 migrations apply DB --local --persist-to ../.panic-d1-state
```

> When running the independent Gateway locally alongside the Control Plane, use the same `database_name`, `database_id`, and `--persist-to ../.panic-d1-state` directory in both repositories, and set `DATA_PLANE_URL="http://127.0.0.1:8788"` in `.dev.vars`. See the [self-hosting guide](../README.md#self-hosting) for the full dual-Worker workflow.

### 4. Run Development Server

```bash
# Next.js UI iteration (reads .env / .env.local; outside Cloudflare Workerd)
npm run dev

# Or preview inside local Workerd with D1, ASSETS, and Workers AI bindings
npx opennextjs-cloudflare build
npx opennextjs-cloudflare preview -- --persist-to ../.panic-d1-state --port 8787
```

Open [http://localhost:3000](http://localhost:3000) (for `npm run dev`) or [http://127.0.0.1:8787](http://127.0.0.1:8787) (for OpenNext preview) to access the local console.

---

## Code Quality & Verification Gates

Before submitting any code, please ensure all quality checks pass locally:

### 1. Unit & Concurrency Tests

```bash
npm test
```
We use **Vitest** for testing algorithm mathematics (LGPA great-circle calculations), SSRF / hostname parsers, D1 native atomic batch mutations, and single-statement SQL quota/slot guards. All tests must pass.

### 2. Code Linting

```bash
npm run lint
```
Our ESLint configuration enforces standard Next.js and TypeScript conventions. Ensure zero lint errors.

### 3. Production Build Validation

```bash
npm run build
```
Validates TypeScript typings, Prisma client generation, and Next.js Turbopack compilation.

---

## Commit Guidelines

We adhere to the [Conventional Commits](https://www.conventionalcommits.org/) specification:

* `feat:` A new feature or algorithm enhancement
* `fix:` A bug fix or boundary protection
* `docs:` Documentation changes
* `test:` Adding or refactoring test cases
* `refactor:` Code restructuring without changing behavior
* `perf:` Performance optimizations
* `chore:` Build process or auxiliary tool updates

Example:
```text
feat(lgpa): introduce geodesic distance interpolation for edge drift
fix(security): sanitize bracketed ipv6 host formats and port ranges
```

---

## Submitting a Pull Request

1. **Fork the Repository**: Create your branch from `main`:
   ```bash
   git checkout -b feat/your-feature-name
   ```
2. **Make Changes**: Write clean, self-documenting code. Add unit tests in `tests/` for new features or bug fixes.
3. **Verify Locally**: Run `npm test`, `npm run lint`, and `npm run build`.
4. **Push & Create PR**: Push your branch to GitHub and open a Pull Request using our [PR Template](PULL_REQUEST_TEMPLATE.md).
5. **Review Process**: Maintainers review pull requests before merging them into `main`.

---

## Community & Conduct

All contributors are expected to uphold our [Code of Conduct](CODE_OF_CONDUCT.md). Please report any unacceptable behavior to `me@andrewwangdev.com`.
