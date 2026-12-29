import { getIronSession, type IronSession, type SessionOptions } from "iron-session";
import { cookies } from "next/headers";

export interface SessionData {
  swiggyToken?: string;
  tokenExpiry?: number;
  pkceVerifier?: string;
  oauthState?: string;
  oauthClientId?: string;
  oauthRedirectUri?: string;
}

interface RefreshData {
  refreshToken?: string;
}

const THIRTY_DAYS = 30 * 24 * 60 * 60;

const getSessionSecret = () => {
  const secret = process.env.SESSION_SECRET;

  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET must be set and at least 32 characters long");
  }

  return secret;
};

const options = (cookieName: string): SessionOptions => ({
  cookieName,
  password: getSessionSecret(),
  ttl: THIRTY_DAYS,
  cookieOptions: {
    secure: process.env.NODE_ENV === "production",
    httpOnly: true,
    sameSite: "lax",
  },
});

export async function getSession(): Promise<IronSession<SessionData>> {
  return getIronSession<SessionData>(await cookies(), options("snaporder-session"));
}

/**
 * The refresh token gets its own cookie: two JWTs sealed together can exceed the
 * 4 KB browser limit for a single cookie.
 */
export async function getRefreshSession(): Promise<IronSession<RefreshData>> {
  return getIronSession<RefreshData>(await cookies(), options("snaporder-refresh"));
}
