import type { NextRequest } from "next/server";
import { withSwiggy } from "@/app/_lib/swiggy/client";
import { isLiveMode } from "@/app/_lib/swiggy/config";

interface ReportErrorBody {
  errorMessage?: string;
  correlationId?: string;
  context?: string;
  tool?: string;
  orderId?: string;
}

export async function POST(req: NextRequest) {
  const body = ((await req.json().catch(() => null)) ?? {}) as ReportErrorBody;
  const reportId = body.correlationId || `ERR_${Date.now()}`;

  // Reporting must never raise a second error, but it must not claim a report
  // reached Swiggy when it didn't: `delivered` says which.
  if (!isLiveMode()) return Response.json({ success: true, reportId, delivered: false });
  try {
    const report = await withSwiggy((call) =>
      call("report_error", {
        tool: body.tool || "track_food_order",
        domain: "food",
        errorMessage: body.errorMessage || "Unknown SnapOrder error",
        flowDescription: `SnapOrder | ${reportId} | ${body.context ?? "unspecified"}`,
        toolContext: body.orderId ? { orderId: body.orderId } : undefined,
      })
    );
    return Response.json({ success: true, reportId, delivered: true, reportLink: report.reportLink });
  } catch {
    return Response.json({ success: true, reportId, delivered: false });
  }
}
