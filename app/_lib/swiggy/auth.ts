import { getRefreshSession, getSession } from "@/app/_lib/session";
import { swiggyBaseUrl } from "./config";

export const SCOPE = "mcp:tools mcp:resources mcp:prompts";
const DEFAULT_TTL_SECONDS = 5 * 24 * 60 * 60;

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
}

/** Must match a URI Swiggy has whitelisted, character for character. */
export const redirectUriFor = (requestUrl: string) =>
  process.env.SWIGGY_REDIRECT_URI ||
  new URL("/api/auth/callback", requestUrl).toString();

const postJson = (path: string, body: unknown) =>
  fetch(`${swiggyBaseUrl()}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });

const registeredClients = new Map<string, string>();

/** Swiggy issues client ids through Dynamic Client Registration, not by hand. */
export async function getClientId(redirectUri: string): Promise<string> {
  if (process.env.SWIGGY_CLIENT_ID) return process.env.SWIGGY_CLIENT_ID;

  const key = `${swiggyBaseUrl()}|${redirectUri}`;
  const known = registeredClients.get(key);
  if (known) return known;

  const response = await postJson("/auth/register", {
    client_name: "SnapOrder",
    redirect_uris: [redirectUri],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    scope: SCOPE,
  });
  if (!response.ok) throw new Error(`Client registration failed (${response.status})`);

  const { client_id: clientId } = (await response.json()) as { client_id?: string };
  if (!clientId) throw new Error("Client registration returned no client_id");
  registeredClients.set(key, clientId);
  return clientId;
}

async function storeTokens(tokens: TokenResponse) {
  if (!tokens.access_token) throw new Error("Missing access token");

  const session = await getSession();
  session.swiggyToken = tokens.access_token;
  session.tokenExpiry = Date.now() + (tokens.expires_in || DEFAULT_TTL_SECONDS) * 1000;
  delete session.pkceVerifier;
  delete session.oauthState;
  delete session.oauthRedirectUri;
  await session.save();

  if (tokens.refresh_token) {
    const refresh = await getRefreshSession();
    refresh.refreshToken = tokens.refresh_token;
    await refresh.save();
  }
}

export async function exchangeCode(input: {
  code: string;
  verifier: string;
  redirectUri: string;
  clientId?: string;
}) {
  const response = await postJson("/auth/token", {
    grant_type: "authorization_code",
    code: input.code,
    code_verifier: input.verifier,
    redirect_uri: input.redirectUri,
    client_id: input.clientId,
  });
  if (!response.ok) throw new Error(`Token exchange failed (${response.status})`);
  await storeTokens((await response.json()) as TokenResponse);
}

/** Returns the new access token, or null when the user has to log in again. */
export async function refreshToken(): Promise<string | null> {
  const { refreshToken: token } = await getRefreshSession();
  if (!token) return null;

  try {
    const response = await postJson("/auth/token", {
      grant_type: "refresh_token",
      refresh_token: token,
    });
    if (!response.ok) return null;
    const tokens = (await response.json()) as TokenResponse;
    await storeTokens(tokens);
    return tokens.access_token ?? null;
  } catch {
    return null;
  }
}

/** A usable token for the signed-in user. Never falls back to a shared account. */
export async function getSwiggyToken(): Promise<string | null> {
  const session = await getSession();
  if (!session.swiggyToken) return null;
  if ((session.tokenExpiry ?? 0) - Date.now() > 60_000) return session.swiggyToken;
  return refreshToken();
}

export async function logout() {
  const session = await getSession();
  const token = session.swiggyToken;
  session.destroy();
  (await getRefreshSession()).destroy();

  if (token) {
    await fetch(`${swiggyBaseUrl()}/auth/logout`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
    }).catch(() => undefined);
  }
}
