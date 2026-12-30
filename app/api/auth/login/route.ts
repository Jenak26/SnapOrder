import crypto from "crypto";
import type { NextRequest } from "next/server";
import { getSession } from "@/app/_lib/session";
import { getClientId, redirectUriFor, SCOPE } from "@/app/_lib/swiggy/auth";
import { isLiveMode, swiggyBaseUrl } from "@/app/_lib/swiggy/config";

export async function GET(req: NextRequest) {
  const fail = (reason: string) =>
    Response.redirect(new URL(`/?auth=error&reason=${reason}`, req.url));

  if (!isLiveMode()) return fail("demo_mode");

  try {
    const redirectUri = redirectUriFor(req.url);
    const clientId = await getClientId(redirectUri);
    const verifier = crypto.randomBytes(32).toString("base64url");
    const state = crypto.randomBytes(16).toString("hex");

    const session = await getSession();
    session.pkceVerifier = verifier;
    session.oauthState = state;
    session.oauthClientId = clientId;
    session.oauthRedirectUri = redirectUri;
    await session.save();

    const authUrl = new URL(`${swiggyBaseUrl()}/auth/authorize`);
    authUrl.search = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      code_challenge: crypto.createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      state,
      scope: SCOPE,
    }).toString();

    return Response.redirect(authUrl);
  } catch (error) {
    console.error("[auth/login]", error instanceof Error ? error.message : "failed");
    return fail("login_unavailable");
  }
}
