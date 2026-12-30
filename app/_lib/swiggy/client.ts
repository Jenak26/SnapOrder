import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { getSwiggyToken, refreshToken } from "./auth";
import { swiggyBaseUrl } from "./config";

export type Json = Record<string, unknown>;

export type SwiggyErrorKind =
  | "auth" // the user must reconnect
  | "rejected" // Swiggy answered and said no
  | "transient"; // no clear answer: timeout, 5xx, dropped connection, 429

export class SwiggyError extends Error {
  constructor(
    message: string,
    readonly kind: SwiggyErrorKind,
    readonly correlationId = "",
    readonly retryAfterMs?: number
  ) {
    super(message);
    this.name = "SwiggyError";
  }
}

export const isRecord = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const UNCLEAR_FAILURE =
  /time[d ]?.?out|upstream|internal error|service unavailable|gateway|network|temporar|\b5\d\d\b|unknown/i;

/**
 * Swiggy puts machine-readable data in `structuredContent`; `content` is prose
 * meant for a model. See their "Read tool results" page.
 */
export function readToolData(result: Json, correlationId = ""): Json {
  const structured = isRecord(result.structuredContent) ? result.structuredContent : undefined;
  const blocks = Array.isArray(result.content) ? result.content.filter(isRecord) : [];
  const text = blocks.find((b) => b.type === "text")?.text;

  let envelope: Json | undefined;
  if (typeof text === "string") {
    try {
      const parsed: unknown = JSON.parse(text);
      if (isRecord(parsed)) envelope = parsed;
    } catch {
      // Prose summary, not data.
    }
  }

  const failed = (p?: Json) => p?.success === false && p.error != null;
  if (result.isError || failed(structured) || failed(envelope)) {
    const error = structured?.error ?? envelope?.error;
    const message =
      (isRecord(error) && typeof error.message === "string" && error.message) ||
      (typeof error === "string" && error) ||
      (typeof text === "string" && !envelope && text) ||
      "Swiggy could not complete that request.";
    throw new SwiggyError(
      message,
      UNCLEAR_FAILURE.test(message) ? "transient" : "rejected",
      correlationId
    );
  }

  const payload = structured && Object.keys(structured).length > 0 ? structured : envelope;
  if (!payload) {
    throw new SwiggyError("Swiggy returned an unreadable response.", "transient", correlationId);
  }
  // Unwrap `{ success, data }`. The cart tools also nest a `data` key inside
  // their payload, so only unwrap when the envelope's own marker is present.
  if (typeof payload.success === "boolean" && isRecord(payload.data)) {
    const { success: _success, message: _message, data, ...siblings } = payload;
    void _success;
    void _message;
    return { ...siblings, ...(data as Json) };
  }
  return payload;
}

function log(entry: Json) {
  // Ids and timings only. Tool arguments and results are personal data.
  console.log(JSON.stringify({ ts: new Date().toISOString(), event: "mcp_tool_call", ...entry }));
}

/** A gateway in front of Swiggy can answer with a web page instead of JSON. */
const plainText = (message: string) =>
  message
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export type CallTool = (
  name: string,
  args?: Json,
  options?: { retry?: boolean }
) => Promise<Json>;

export interface SwiggyConnection {
  call: CallTool;
  close: () => Promise<void>;
}

const MAX_ATTEMPTS = 4;
const RETRY_BUDGET_MS = 30_000;
const CALL_TIMEOUT_MS = 20_000;

async function connect(token: string): Promise<SwiggyConnection> {
  let lastStatus: number | undefined;
  let retryAfterMs: number | undefined;
  let requestIds: Json = {};

  const client = new Client({ name: "snaporder", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(`${swiggyBaseUrl()}/food`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    // A resumed stream must never replay an order.
    reconnectionOptions: {
      maxRetries: 0,
      initialReconnectionDelay: 1000,
      maxReconnectionDelay: 1000,
      reconnectionDelayGrowFactor: 1,
    },
    fetch: async (url, init) => {
      const response = await fetch(url, init);
      if ((init?.method ?? "GET").toUpperCase() === "POST") {
        lastStatus = response.status;
        requestIds = Object.fromEntries(
          ["x-amz-cf-id", "x-request-id", "cf-ray", "server"]
            .map((name) => [name, response.headers.get(name)])
            .filter(([, value]) => value)
        );
        const seconds = Number(response.headers.get("Retry-After"));
        retryAfterMs = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : undefined;
      }
      return response;
    },
  });

  const classify = (error: unknown, correlationId: string) => {
    if (error instanceof SwiggyError) return error;
    const message = error instanceof Error ? error.message : "";
    const code = (error as { code?: unknown })?.code;
    // The SDK reuses -32001 for its own client-side timeouts.
    const unauthenticated =
      lastStatus === 401 ||
      lastStatus === 419 ||
      (code === -32001 && !/timed out/i.test(message));
    if (unauthenticated) {
      return new SwiggyError("Your Swiggy session has expired. Please reconnect.", "auth", correlationId);
    }
    if (lastStatus === 429) {
      return new SwiggyError(
        "Swiggy is busy right now. Please try again shortly.",
        "transient",
        correlationId,
        retryAfterMs ?? 30_000
      );
    }
    if (lastStatus === 403) {
      return new SwiggyError(
        "Swiggy isn't accepting requests from SnapOrder right now. Please try again later.",
        "rejected",
        correlationId
      );
    }
    if ((lastStatus && lastStatus >= 400 && lastStatus < 500) || code === -32602 || code === -32601) {
      return new SwiggyError("Swiggy rejected that request.", "rejected", correlationId);
    }
    return new SwiggyError("Swiggy did not respond. Please try again.", "transient", correlationId);
  };

  try {
    await client.connect(transport, { timeout: CALL_TIMEOUT_MS });
  } catch (error) {
    await client.close().catch(() => undefined);
    const failure = classify(error, "");
    // Nothing personal has been sent yet, so Swiggy's own reason is safe to log.
    console.error(
      JSON.stringify({
        ts: new Date().toISOString(),
        event: "mcp_connect_failed",
        kind: failure.kind,
        http_status: lastStatus,
        // Swiggy support can look a blocked request up by these.
        request_ids: requestIds,
        reason: plainText(error instanceof Error ? error.message : "")
          .replaceAll(token, "[token]")
          .slice(0, 300),
      })
    );
    throw failure;
  }

  const call: CallTool = async (name, args = {}, { retry = true } = {}) => {
    const startedAt = Date.now();

    for (let attempt = 1; ; attempt++) {
      const correlationId = randomUUID();
      const callStart = Date.now();
      lastStatus = undefined;
      retryAfterMs = undefined;

      try {
        const result = await client.callTool({ name, arguments: args }, undefined, {
          timeout: CALL_TIMEOUT_MS,
        });
        const data = readToolData(result as Json, correlationId);
        log({ tool: name, correlation_id: correlationId, duration_ms: Date.now() - callStart, status: "ok" });
        return data;
      } catch (caught) {
        const error = classify(caught, correlationId);
        log({
          tool: name,
          correlation_id: correlationId,
          duration_ms: Date.now() - callStart,
          status: "error",
          kind: error.kind,
          http_status: lastStatus,
        });

        const delay = error.retryAfterMs ?? 500 * 2 ** (attempt - 1) * (1 + Math.random() * 0.3);
        const outOfBudget = Date.now() - startedAt + delay > RETRY_BUDGET_MS;
        if (!retry || error.kind !== "transient" || attempt >= MAX_ATTEMPTS || outOfBudget) {
          throw error;
        }
        await sleep(delay);
      }
    }
  };

  return { call, close: () => client.close().catch(() => undefined) };
}

/**
 * Opens one MCP session for the signed-in user. Token refresh happens only here,
 * before any tool runs, so a refresh can never cause a tool call to be replayed.
 */
export async function openSwiggy(): Promise<SwiggyConnection> {
  const notConnected = () =>
    new SwiggyError("Connect your Swiggy account to continue.", "auth");

  const token = await getSwiggyToken();
  if (!token) throw notConnected();

  try {
    return await connect(token);
  } catch (error) {
    if (!(error instanceof SwiggyError) || error.kind !== "auth") throw error;
    const fresh = await refreshToken();
    if (!fresh) throw notConnected();
    return connect(fresh);
  }
}

export async function withSwiggy<T>(work: (call: CallTool) => Promise<T>): Promise<T> {
  const connection = await openSwiggy();
  try {
    return await work(connection.call);
  } finally {
    await connection.close();
  }
}

export function swiggyErrorResponse(error: unknown): Response {
  if (error instanceof SwiggyError) {
    const status = error.kind === "auth" ? 401 : error.kind === "rejected" ? 422 : 503;
    return Response.json(
      { error: error.message, code: error.kind, reference: error.correlationId || undefined },
      { status }
    );
  }
  console.error("[swiggy]", error instanceof Error ? error.message : "unexpected error");
  return Response.json({ error: "Something went wrong. Please try again.", code: "internal" }, { status: 500 });
}
