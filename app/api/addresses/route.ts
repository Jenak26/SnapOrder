import { swiggyErrorResponse, withSwiggy } from "@/app/_lib/swiggy/client";
import { getAddresses } from "@/app/_lib/swiggy/food";

export async function GET() {
  try {
    return Response.json(await withSwiggy(getAddresses));
  } catch (error) {
    return swiggyErrorResponse(error);
  }
}
