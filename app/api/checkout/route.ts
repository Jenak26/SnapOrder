import type { NextRequest } from "next/server";
import { swiggyErrorResponse, withSwiggy } from "@/app/_lib/swiggy/client";
import { checkout } from "@/app/_lib/swiggy/food";

export const maxDuration = 120;

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as {
    addressId?: string;
    cartVersion?: string;
  } | null;
  if (!body?.addressId || !body.cartVersion) {
    return Response.json({ error: "Please review your cart again.", code: "bad_request" }, { status: 400 });
  }
  const { addressId, cartVersion } = body;

  try {
    return Response.json(await withSwiggy((call) => checkout(call, { addressId, cartVersion })));
  } catch (error) {
    return swiggyErrorResponse(error);
  }
}
