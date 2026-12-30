import type { NextRequest } from "next/server";
import { swiggyErrorResponse, withSwiggy } from "@/app/_lib/swiggy/client";
import { searchRestaurants } from "@/app/_lib/swiggy/food";

export async function GET(req: NextRequest) {
  const query = req.nextUrl.searchParams.get("query")?.trim();
  const addressId = req.nextUrl.searchParams.get("addressId");
  if (!query || !addressId) {
    return Response.json({ error: "Missing search details.", code: "bad_request" }, { status: 400 });
  }
  try {
    return Response.json(await withSwiggy((call) => searchRestaurants(call, query, { addressId })));
  } catch (error) {
    return swiggyErrorResponse(error);
  }
}
