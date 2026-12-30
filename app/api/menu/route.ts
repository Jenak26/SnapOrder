import type { NextRequest } from "next/server";
import { generateFallbackRestaurant, generateMockMenuSections } from "@/app/_lib/menu";
import {
  biryaniRestaurants,
  burgerRestaurants,
  dosaRestaurants,
  pastaRestaurants,
  pizzaRestaurants,
} from "@/app/_lib/mockRestaurants";
import { swiggyErrorResponse, withSwiggy } from "@/app/_lib/swiggy/client";
import { isLiveMode } from "@/app/_lib/swiggy/config";
import { getMenu, searchMenu } from "@/app/_lib/swiggy/food";

const demoRestaurants = [
  ...burgerRestaurants,
  ...pizzaRestaurants,
  ...biryaniRestaurants,
  ...dosaRestaurants,
  ...pastaRestaurants,
];

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const restaurantId = params.get("restaurantId");
  if (!restaurantId) {
    return Response.json({ success: false, error: "Missing restaurantId parameter" }, { status: 400 });
  }

  if (!isLiveMode()) {
    const restaurant =
      demoRestaurants.find((r) => r.id === restaurantId || r.name === restaurantId) ??
      generateFallbackRestaurant(restaurantId);
    return Response.json({ success: true, sections: generateMockMenuSections(restaurant) });
  }

  // Live: a failure is reported as one. Never substitute sample dishes.
  const addressId = params.get("addressId");
  if (!addressId) return Response.json({ error: "Choose a delivery address first." }, { status: 400 });
  const query = params.get("query");
  const page = Math.max(1, Number(params.get("page")) || 1);
  const place = { addressId };

  try {
    return Response.json(
      await withSwiggy(async (call) =>
        query
          ? { items: await searchMenu(call, { query, restaurantId, place }) }
          : getMenu(call, { restaurantId, place, page })
      )
    );
  } catch (error) {
    return swiggyErrorResponse(error);
  }
}
