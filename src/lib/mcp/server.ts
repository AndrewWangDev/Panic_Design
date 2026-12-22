import { McpServer, ProtocolError, ProtocolErrorCode } from '@modelcontextprotocol/server';
import { CfWorkerJsonSchemaValidator } from '@modelcontextprotocol/server/validators/cf-worker';
import * as z from 'zod/v4';
import { getDataPlaneBaseUrl } from '@/lib/dataPlaneConfig';
import { queryAuditLogsForUser } from '@/lib/services/auditLogs';
import {
  EdgeRequestMetadata,
  listChaosTokensForUser,
  mintChaosTokenForUser,
  revokeAllChaosTokensForUser,
  revokeChaosTokenForUser
} from '@/lib/services/chaosTokens';
import { getUserQuotaStats } from '@/lib/services/userStats';

const CHARACTER_LIMIT = 25_000;

export interface ChaosMcpServerContext {
  userId: string;
  edgeMeta?: EdgeRequestMetadata;
  expectedApiKeyHash?: string;
  expectedJwtSalt?: number;
  dataPlaneUrl?: string;
  requestSelfHosts?: Iterable<string>;
}

function buildFaultMatrixSpec(dataPlaneUrl: string) {
  return {
    service: 'Panic Design Chaos Engineering Gateway',
    controlPlaneUrl: 'https://panic.andrewwangdev.com',
    dataPlaneUrl,
  dataPlaneAuthHeaders: ['X-Chaos-Token: <jwt>', 'Authorization: Bearer <jwt>', '?token=<jwt>'],
  faultTypes: {
    '502': 'Bad Gateway (bad_gateway) — immediate edge connection refused simulation',
    '504': 'Gateway Timeout (gateway_timeout) — 2000ms stall before timeout response',
    '429': 'Too Many Requests (rate_limit_exceeded) — simulated rate limiting',
    '444': 'Deterministic fault mode that stops upstream forwarding for eligible requests and returns HTTP 444 with an empty body',
    latency: 'Dynamic latency injection (0-10000ms) with optional jitter, distribution, payload mutilation, and packetLoss (0-100% probability of simulated loss per eligible HTTP request, signaled by an empty HTTP 444 before upstream forwarding)'
  },
  distributions: ['Uniform', 'Normal', 'Spikes'],
  mutilationStrategies: ['None', 'Unexpected EOF', 'Type Poisoning', 'Empty Shell'],
  scopes: ['Global', 'Cloud ASNs', 'Cellular', 'Cross-Region', 'Bots Only'],
  observabilityHeaders: {
    'x-panic-colo': 'Cloudflare edge PoP executing the request',
    'x-panic-t2': 'Actual injected latency in ms',
    'x-panic-t3': 'Upstream origin round-trip time in ms',
    'X-Chaos-Executed-Fault': 'Authoritative gateway execution outcome matching ChaosLog.injectedFault (e.g. 502, 504, 429, 444, DROP_444, MUTATION:Type Poisoning, latency, NO_FAULT_TRIGGERED, UPSTREAM_ERROR, PASSTHROUGH, PASSTHROUGH_UPSTREAM_ERROR)',
    'X-Chaos-Mutilated': 'Set only when payload mutation actually modified the response body',
    'X-Chaos-Mutation-Skipped': 'Reason why payload mutation was skipped (e.g. empty body, non-JSON, no poisonable fields, compressed, >2 MiB)'
  },
  executedFaultOutcomes: [
    '502',
    '504',
    '429',
    '444',
    'DROP_444',
    'MUTATION:Empty Shell',
    'MUTATION:Unexpected EOF',
    'MUTATION:Type Poisoning',
    'latency',
    'NO_FAULT_TRIGGERED',
    'UPSTREAM_ERROR',
    'PASSTHROUGH',
    'PASSTHROUGH_UPSTREAM_ERROR',
    'TOKEN_MINTED',
    'TOKEN_REVOKED'
  ],
    limits: {
      maxConcurrentActiveTokens: 5,
      agentTokenTtlHoursRange: '0.05 to 2.0 (default 0.25)',
      sharedAccountInvocationQuota: '30/hour and 100/day shared across token minting, Dashboard RUN probes, AI What-if, and AI AutoFill (UTC windows)',
      hourlyQuota: 30,
      dailyQuota: 100,
      ssrfPolicy: 'Dual-stack A + AAAA private/loopback/link-local IP blocking (Fail-Closed)'
    }
  };
}

function toolError(message: string) {
  return {
    isError: true as const,
    content: [{ type: 'text' as const, text: message }]
  };
}

function toolJsonSuccess<T extends Record<string, unknown>>(data: T) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
    structuredContent: data
  };
}

/**
 * Creates a fresh per-request McpServer instance bound to a single authenticated Panic Design user.
 * Uses CfWorkerJsonSchemaValidator to remain strictly free of dynamic code generation in Cloudflare Workers.
 */
export function createChaosMcpServer(context: ChaosMcpServerContext): McpServer {
  const { userId, edgeMeta, expectedApiKeyHash, expectedJwtSalt, requestSelfHosts } = context;
  const dataPlaneUrl = context.dataPlaneUrl ?? getDataPlaneBaseUrl();

  const server = new McpServer(
    {
      name: 'panic-design-mcp-server',
      version: '1.0.0'
    },
    {
      jsonSchemaValidator: new CfWorkerJsonSchemaValidator(),
      instructions:
        `Use Panic Design MCP tools to manage ephemeral chaos tokens and inspect gateway telemetry. Send actual test HTTP traffic directly to ${dataPlaneUrl} with header X-Chaos-Token: <jwtToken>. Inspect the gateway-owned X-Chaos-Executed-Fault header and correlate with gateway audit logs using tokenId, Ray ID, executedAt, and statusCode. Expect injectedFault="DROP_444" (statusCode=444) for probabilistic packetLoss hits and injectedFault="444" (statusCode=444) for direct 444. Treat a timeout, connection failure, HTTP 000, missing response, or unexecuted request alone as inconclusive.`
    }
  );

  // 1. Mint Chaos Token
  server.registerTool(
    'panic_mint_chaos_token',
    {
      title: 'Mint Chaos Token',
      description: `Mint a short-lived signed JWT Chaos Token for injecting simulated faults via ${dataPlaneUrl}.

Use fault="latency" with packetLoss for probabilistic loss per eligible HTTP request, or fault="444" for deterministic injection on eligible requests. Both modes stop upstream forwarding on injection and intentionally return an empty HTTP 444 as an observable signal. Gateway responses emit X-Chaos-Executed-Fault and audit entries record the actual executed outcome (DROP_444 for probabilistic loss hits, 444 for direct 444, MUTATION:<strategy> for applied mutations, latency for delay-only runs, NO_FAULT_TRIGGERED when no fault fired, or UPSTREAM_ERROR / PASSTHROUGH*).

Examples:
  - Inject 502 error against api.example.com: targetHost="api.example.com", fault="502"
  - Simulate loss with 10% probability per eligible request, with 600ms base latency and 100ms jitter on requests that continue: targetHost="api.example.com", fault="latency", latency=600, jitter=100, packetLoss=10
  - Return an empty HTTP 444 for every eligible request: targetHost="api.example.com", fault="444"

Note: When fault is "latency", jitter must be <= latency. Accounts are limited to 5 concurrent active tokens; if CONCURRENT_CAP_EXCEEDED is returned, call panic_list_chaos_tokens and panic_revoke_chaos_token first.`,
      inputSchema: z.strictObject({
        targetHost: z.string().min(1).describe('Public domain or IP[:port] of upstream service (private/loopback/internal hosts blocked). Example: "httpbin.org" or "api.example.com:8443"'),
        fault: z.enum(['502', '504', '429', '444', 'latency']).describe('Simulated fault mode. "444" deterministically returns an empty HTTP 444 for eligible requests. Use "latency" with packetLoss for probabilistic loss.'),
        scope: z.enum(['Global', 'Cloud ASNs', 'Cellular', 'Cross-Region', 'Bots Only']).default('Global').describe('Edge PoP / traffic matching scope'),
        latency: z.number().min(0).max(10000).default(0).describe('Injected base delay in ms (0-10000)'),
        jitter: z.number().min(0).max(10000).default(0).describe('Latency variance in ms (0-10000; must be <= latency when fault="latency")'),
        distribution: z.enum(['Uniform', 'Normal', 'Spikes']).default('Uniform').describe('Statistical latency distribution'),
        packetLoss: z.number().min(0).max(100).default(0).describe('Simulated loss probability (0-100%) per eligible HTTP request in latency mode. 0 disables loss, 100 always triggers, and intermediate rates are sampled independently. A hit stops upstream forwarding and returns an empty HTTP 444.'),
        mutilationStrategy: z.enum(['None', 'Unexpected EOF', 'Type Poisoning', 'Empty Shell']).default('None').describe('Response payload corruption mode'),
        customTtl: z.number().min(0.05).max(2).default(0.25).describe('Token lifetime in hours (0.05 to 2.0, default 0.25h)')
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      }
    },
    async (args) => {
      const result = await mintChaosTokenForUser({
        userId,
        targetHost: args.targetHost,
        scope: args.scope,
        fault: args.fault,
        latency: args.latency,
        jitter: args.jitter,
        distribution: args.distribution,
        packetLoss: args.packetLoss,
        mutilationStrategy: args.mutilationStrategy,
        customTtl: args.customTtl,
        edgeMeta,
        expectedApiKeyHash,
        expectedJwtSalt,
        requestSelfHosts
      });

      if (!result.ok) {
        if (result.error === 'CONCURRENT_CAP_EXCEEDED') {
          const activeList = result.activeTokens?.map(t => `${t.id} (${t.hint || 'no-hint'})`).join(', ') || 'call panic_list_chaos_tokens';
          return toolError(
            `${result.error}: ${result.message} Active tokens: [${activeList}]. Call panic_revoke_chaos_token to free a slot before minting.`
          );
        }
        return toolError(`${result.error}: ${result.message}`);
      }

      return toolJsonSuccess(result.data);
    }
  );

  // 2. List Chaos Tokens
  server.registerTool(
    'panic_list_chaos_tokens',
    {
      title: 'List Chaos Tokens',
      description: 'List recent chaos tokens and inspect current concurrent slot occupancy (max 5 active tokens allowed). Use this before minting if you need remainingSlots or token IDs to revoke.',
      inputSchema: z.strictObject({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    },
    async () => {
      const data = await listChaosTokensForUser(userId, expectedJwtSalt);
      return toolJsonSuccess(data as unknown as Record<string, unknown>);
    }
  );

  // 3. Revoke Single Chaos Token
  server.registerTool(
    'panic_revoke_chaos_token',
    {
      title: 'Revoke Chaos Token',
      description: 'Mark a specific Chaos Token as revoked by tokenId and free an active slot. Gateway checks can reuse cached state. Use panic_list_chaos_tokens to look up the tokenId.',
      inputSchema: z.strictObject({
        tokenId: z.string().min(1).describe('ID of the token to revoke (from panic_mint_chaos_token or panic_list_chaos_tokens)')
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false
      }
    },
    async ({ tokenId }) => {
      const result = await revokeChaosTokenForUser(userId, tokenId, edgeMeta);
      if (!result.ok) {
        return toolError(`${result.error}: ${result.message} Call panic_list_chaos_tokens to inspect valid token IDs.`);
      }
      return toolJsonSuccess(result.data);
    }
  );

  // 4. Revoke All Chaos Tokens (Emergency Kill Switch)
  server.registerTool(
    'panic_revoke_all_chaos_tokens',
    {
      title: 'Revoke All Chaos Tokens',
      description: 'Rotate the account jwtSalt and mark all active Chaos Tokens as revoked via an atomic D1 batch. Edge Gateway revocation checks reuse a short micro-cache (~5s normal TTL, up to 60s stale fallback on D1 errors). Requires confirm=true.',
      inputSchema: z.strictObject({
        confirm: z.literal(true).describe('Must be explicitly set to true to confirm global revocation of all active chaos tokens')
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false
      }
    },
    async () => {
      const result = await revokeAllChaosTokensForUser(userId, 'AGENT_API', edgeMeta);
      if (!result.ok) {
        return toolError(`${result.error}: ${result.message}`);
      }
      return toolJsonSuccess({
        ...result.data,
        message: 'All active chaos tokens have been revoked and account jwtSalt rotated.'
      });
    }
  );

  // 5. Get Quota & Occupancy Status
  server.registerTool(
    'panic_get_quota_status',
    {
      title: 'Get Quota Status',
      description: 'Check current active token slots (max 5 concurrent) plus shared hourly (max 30) and daily (max 100) account invocation quota usage (shared across token minting, Dashboard RUN probes, AI What-if, and AI AutoFill) and UTC reset timestamps.',
      inputSchema: z.strictObject({}),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    },
    async () => {
      const result = await getUserQuotaStats(userId);
      if (!result.ok) {
        return toolError(result.error);
      }
      return toolJsonSuccess(result.data as unknown as Record<string, unknown>);
    }
  );

  // 6. Query Audit Logs
  server.registerTool(
    'panic_query_audit_logs',
    {
      title: 'Query Audit Logs',
      description: 'Query recorded audit events and aggregated execution metrics. Gateway writes are asynchronous and rate-limited per token. Summary totalInjections and todayInjections count strictly actual executed fault injections (excluding TOKEN_MINTED, TOKEN_REVOKED, PASSTHROUGH, PASSTHROUGH_UPSTREAM_ERROR, UPSTREAM_ERROR, and NO_FAULT_TRIGGERED), while totalAuditEvents reports all records and faultCounts reports actual executed fault dimensions over the recent 500-event window (compound delay+mutation logs increment both the mutation strategy and latency). Filter by target and/or fault (omit source or note that gateway execution logs inherit the minted token source, e.g. AGENT_API for MCP/REST tokens), then correlate matching entries by tokenId, rayId, and executedAt timestamp.',
      inputSchema: z.strictObject({
        source: z.enum(['WEB_DASHBOARD', 'AGENT_API', 'DIRECT_DATA_PLANE']).optional().describe('Optional ingress source filter (MCP/REST-minted tokens inherit source="AGENT_API" in gateway execution logs; omit to inspect all sources)'),
        fault: z.string().optional().describe('Optional injectedFault filter. Exact values: "502", "504", "429", "444", "DROP_444", "MUTATION:Empty Shell", "MUTATION:Unexpected EOF", "MUTATION:Type Poisoning", "NO_FAULT_TRIGGERED", "UPSTREAM_ERROR", "PASSTHROUGH_UPSTREAM_ERROR", "TOKEN_MINTED", "TOKEN_REVOKED". Group aliases: "latency" matches the full latency policy family (latency, DROP_444, MUTATION:*, NO_FAULT_TRIGGERED, UPSTREAM_ERROR); "PASSTHROUGH" matches PASSTHROUGH, FAIL_OPEN, and PASSTHROUGH_UPSTREAM_ERROR.'),
        target: z.string().optional().describe('Optional targetUrl substring filter'),
        page: z.number().int().min(1).default(1).describe('1-based page number'),
        limit: z.number().int().min(1).max(50).default(20).describe('Page size (1-50, default 20)')
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      }
    },
    async ({ source, fault, target, page, limit }) => {
      const result = await queryAuditLogsForUser({
        userId,
        source: source ?? null,
        fault: fault ?? null,
        target: target ?? null,
        page,
        limit
      });

      if (!result.ok) {
        return toolError(`${result.error}: ${result.message}`);
      }

      const data = result.data;
      // Enforce context character budget by reducing returned log slice rather than corrupting JSON.
      let logs = data.logs;
      let payload = { ...data, logs, truncatedForContextBudget: false };
      let serialized = JSON.stringify(payload, null, 2);

      while (logs.length > 1 && serialized.length > CHARACTER_LIMIT) {
        logs = logs.slice(0, Math.ceil(logs.length / 2));
        payload = { ...data, logs, truncatedForContextBudget: true };
        serialized = JSON.stringify(payload, null, 2);
      }

      return {
        content: [{ type: 'text' as const, text: serialized }],
        structuredContent: payload as unknown as Record<string, unknown>
      };
    }
  );

  // Resources
  server.registerResource(
    'fault_matrix_spec',
    'panic://specs/fault-matrix',
    {
      title: 'Panic Design Fault Matrix & Gateway Spec',
      description: 'Supported fault injection types, headers, edge observability metadata, and safety limits.',
      mimeType: 'application/json'
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify(buildFaultMatrixSpec(dataPlaneUrl), null, 2)
        }
      ]
    })
  );

  server.registerResource(
    'active_tokens_snapshot',
    'panic://tokens/active',
    {
      title: 'Active Chaos Tokens Snapshot',
      description: 'Live snapshot of active chaos tokens and remaining concurrent slots for the authenticated account.',
      mimeType: 'application/json'
    },
    async (uri) => {
      try {
        const result = await listChaosTokensForUser(userId, expectedJwtSalt);
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: 'application/json',
              text: JSON.stringify(
                {
                  activeTokensCount: result.activeTokensCount,
                  remainingSlots: result.remainingSlots,
                  activeTokens: result.tokens.filter(t => t.status === 'active')
                },
                null,
                2
              )
            }
          ]
        };
      } catch (err) {
        throw new ProtocolError(
          ProtocolErrorCode.InternalError,
          err instanceof Error ? err.message : 'Failed to load active tokens'
        );
      }
    }
  );

  // Prompt
  server.registerPrompt(
    'chaos_resilience_experiment',
    {
      title: 'Chaos Resilience Experiment Workflow',
      description: 'Step-by-step workflow to run a controlled fault-injection test against an upstream host and verify client resilience.',
      argsSchema: z.object({
        targetHost: z.string().describe('Target upstream hostname (e.g. api.example.com)'),
        faultScenario: z.string().describe('Desired scenario (e.g. "direct HTTP 444", "800ms latency with 20% simulated loss per eligible HTTP request")')
      })
    },
    ({ targetHost, faultScenario }) => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: `Run a controlled Chaos Engineering experiment against "${targetHost}" simulating "${faultScenario}":

1. Call \`panic_get_quota_status\` to check remaining active slots and quota.
2. Call \`panic_mint_chaos_token\` for targetHost="${targetHost}" with matching fault parameters (if CONCURRENT_CAP_EXCEEDED occurs, call \`panic_list_chaos_tokens\` and revoke stale tokens first). Configure probabilistic loss with fault="latency" and packetLoss. Use fault="444" for deterministic injection.
3. Direct your test HTTP requests to \`${dataPlaneUrl}\` with header \`X-Chaos-Token: <jwtToken>\` and verify application retry/circuit-breaker/fallback behavior plus \`X-Chaos-Executed-Fault\`, \`x-panic-colo\`, \`x-panic-t2\`, \`x-panic-t3\`, and \`cf-ray\` headers.
4. Call \`panic_query_audit_logs\` filtering by \`target="${targetHost}"\` (and optionally \`fault\`; omit \`source\` since gateway logs inherit the minted token's \`source\`, e.g. \`AGENT_API\`), then correlate the returned logs using this run's \`tokenId\`, \`rayId\`, and \`executedAt\` timestamp to confirm \`injectedFault\`, \`edgeColo\`, \`statusCode\`, and \`latencyMs\`.
   - For probabilistic loss, verify the empty HTTP 444 response (\`X-Chaos-Executed-Fault: DROP_444\`) against a matching gateway execution record with \`injectedFault="DROP_444"\` and \`statusCode=444\`. Direct 444 has \`injectedFault="444"\` and \`statusCode=444\`.
   - Filtering with \`fault="latency"\` returns the full active latency policy family (\`latency\`, \`DROP_444\`, \`MUTATION:*\`, \`NO_FAULT_TRIGGERED\`, and \`UPSTREAM_ERROR\`).
   - With packetLoss=0, requests continue without probabilistic loss. With packetLoss=100, every eligible request hits the loss branch. Intermediate values are sampled independently per eligible request, so the observed rate in a finite run can differ from the configured rate. Requests that miss continue through normal degradation and forwarding, with the status determined by subsequent processing.
   - A timeout, connection failure, HTTP 000, missing response, or unexecuted request alone is inconclusive. Require a matching HTTP 444, \`X-Chaos-Executed-Fault\`, and gateway execution record to confirm simulated loss.
5. Call \`panic_revoke_chaos_token\` with the \`tokenId\` once verification finishes so the slot is cleanly released.`
          }
        }
      ]
    })
  );

  return server;
}
