import type { NextRequest } from "next/server";
import { stageFor } from "@/app/_lib/mockMcp";
import { swiggyErrorResponse, withSwiggy } from "@/app/_lib/swiggy/client";
import { isLiveMode } from "@/app/_lib/swiggy/config";
import { trackOrder } from "@/app/_lib/swiggy/food";

/**
 * Demo only: first time each order was polled. Stages derive from elapsed time
 * rather than a poll counter, so the timeline survives a refetch or reload.
 */
const firstSeen = new Map<string, number>();

export async function GET(req: NextRequest) {
  const orderId = req.nextUrl.searchParams.get("orderId");
  if (!orderId) {
    return Response.json({ success: false, error: "Missing orderId parameter" }, { status: 400 });
  }

  if (isLiveMode()) {
    try {
      return Response.json(await withSwiggy((call) => trackOrder(call, orderId)));
    } catch (error) {
      return swiggyErrorResponse(error);
    }
  }

  const startedAt = firstSeen.get(orderId) ?? Date.now();
  firstSeen.set(orderId, startedAt);
  return Response.json({ success: true, data: stageFor(Date.now() - startedAt) });
}
