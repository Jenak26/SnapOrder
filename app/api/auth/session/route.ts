import { getRefreshSession, getSession } from "@/app/_lib/session";
import { getSwiggyToken } from "@/app/_lib/swiggy/auth";

export async function GET() {
  const isConnected = Boolean(await getSwiggyToken());
  const { tokenExpiry } = await getSession();
  const canRefresh = Boolean((await getRefreshSession()).refreshToken);
  const remainingMs = isConnected && tokenExpiry ? tokenExpiry - Date.now() : 0;

  return Response.json({
    isConnected,
    tokenExpiry: isConnected ? (tokenExpiry ?? null) : null,
    expiresInMinutes: isConnected ? Math.max(0, Math.ceil(remainingMs / 60000)) : null,
    // With a refresh token the session renews itself, so there's nothing to warn about.
    isExpiringSoon: isConnected && !canRefresh && remainingMs < 30 * 60 * 1000,
  });
}
