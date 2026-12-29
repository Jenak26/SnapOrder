import type { NextRequest } from "next/server";
import { getSession } from "@/app/_lib/session";
import { exchangeCode } from "@/app/_lib/swiggy/auth";

export async function GET(req: NextRequest) {
  const home = (query: string) => Response.redirect(new URL(`/?${query}`, req.url));
  const params = req.nextUrl.searchParams;
  const code = params.get("code");
  const state = params.get("state");

  const session = await getSession();
  const { oauthState, pkceVerifier, oauthRedirectUri, oauthClientId } = session;
  // One attempt per login: a replayed callback finds nothing to match.
  delete session.oauthState;
  delete session.pkceVerifier;
  delete session.oauthRedirectUri;
  await session.save();

  if (!state || !oauthState || state !== oauthState) {
    return home("auth=error&reason=state_mismatch");
  }
  if (params.get("error")) return home("auth=error&reason=denied");
  if (!code || !pkceVerifier || !oauthRedirectUri) {
    return home("auth=error&reason=token_exchange");
  }

  try {
    await exchangeCode({
      code,
      verifier: pkceVerifier,
      redirectUri: oauthRedirectUri,
      clientId: oauthClientId,
    });
    return home("auth=success");
  } catch (error) {
    console.error("[auth/callback]", error instanceof Error ? error.message : "failed");
    return home("auth=error&reason=token_exchange");
  }
}
