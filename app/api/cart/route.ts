import type { NextRequest } from "next/server";
import { swiggyErrorResponse, withSwiggy } from "@/app/_lib/swiggy/client";
import { changeCart, getCart, type CartChange } from "@/app/_lib/swiggy/food";

const bad = (error: string) => Response.json({ error, code: "bad_request" }, { status: 400 });

export async function GET(req: NextRequest) {
  const addressId = req.nextUrl.searchParams.get("addressId");
  if (!addressId) return bad("Choose a delivery address first.");
  try {
    const { cart } = await withSwiggy((call) => getCart(call, addressId));
    return Response.json({ cart });
  } catch (error) {
    return swiggyErrorResponse(error);
  }
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as Partial<CartChange> | null;
  const { addressId, restaurantId, itemId, itemName, quantity } = body ?? {};
  if (!addressId || !restaurantId || !itemId || !itemName) return bad("Missing cart details.");
  if (!Number.isInteger(quantity) || quantity! < 0 || quantity! > 20) return bad("Invalid quantity.");

  try {
    const result = await withSwiggy((call) => changeCart(call, body as CartChange));
    return Response.json(result, { status: result.status === "conflict" ? 409 : 200 });
  } catch (error) {
    return swiggyErrorResponse(error);
  }
}
