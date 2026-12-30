import type { NextRequest } from "next/server";
import { logout } from "@/app/_lib/swiggy/auth";

export async function GET(req: NextRequest) {
  await logout();
  return Response.redirect(new URL("/", req.url));
}
