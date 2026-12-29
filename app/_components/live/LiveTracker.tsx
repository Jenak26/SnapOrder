"use client";

import { useState } from "react";
import useSWR from "swr";
import { ChevronUp, X } from "lucide-react";
import { DOCK } from "@/app/_hooks/useDockHeight";
import type { LiveTracking } from "@/app/_lib/swiggy/types";
import SwiggyAttribution from "../SwiggyAttribution";

const fetcher = async (url: string): Promise<LiveTracking> => {
  const response = await fetch(url);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error);
  return body;
};

/** Shows Swiggy's own status wording rather than guessing at a stage. */
export default function LiveTracker({ orderId, restaurantName, onClose }: { orderId: string; restaurantName: string; onClose: () => void }) {
  const [open, setOpen] = useState(true);
  const [report, setReport] = useState<"idle" | "sending" | "sent" | "failed">("idle");
  // Swiggy asks for no more than one poll every 10 seconds.
  const { data, error } = useSWR(orderId ? `/api/agent/track?orderId=${encodeURIComponent(orderId)}` : null, fetcher, {
    refreshInterval: 15000,
    dedupingInterval: 10000,
    errorRetryInterval: 20000,
  });

  const headline = data?.found
    ? data.title ?? data.status ?? "Order in progress"
    : data
      ? "No longer an active order"
      : orderId ? "Getting status…" : "Order placed";

  const sendReport = async () => {
    setReport("sending");
    try {
      const response = await fetch("/api/mcp/report-error", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ errorMessage: "User-reported order issue", context: "order_tracker", orderId }),
      });
      setReport((await response.json()).delivered ? "sent" : "failed");
    } catch {
      setReport("failed");
    }
  };

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        style={{ bottom: `calc(${DOCK.agent} + 1.5rem)` }}
        className="fixed left-1/2 z-40 flex h-12 max-w-[90vw] -translate-x-1/2 items-center gap-3 rounded-full bg-ink px-5 text-[13px] text-paper"
      >
        <span className="truncate">{data?.eta ?? headline}</span>
        <ChevronUp size={15} />
      </button>
    );
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label="Order status">
      <div className="absolute inset-0 bg-ink/60" onClick={() => setOpen(false)} />
      <div className="relative w-full max-w-[420px] bg-card p-6">
        <button onClick={() => setOpen(false)} aria-label="Minimise" className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full border border-rule text-ink"><X size={16} /></button>
        <p className="label label-chilli">Swiggy order placed</p>
        <h3 className="serif mt-2 pr-14 text-[24px] leading-tight text-ink">{restaurantName}</h3>
        {orderId && <p className="mono mt-1 text-[11px] text-ink-3">{orderId}</p>}

        <div className="my-6 border-y border-rule py-6" role="status">
          <p className="text-[18px] font-medium text-ink">{headline}</p>
          {data?.subtitle && <p className="mt-1 text-[14px] text-ink-2">{data.subtitle}</p>}
          {data?.eta && <p className="mono mt-3 text-[15px] font-semibold text-ink">{data.eta}</p>}
          {data?.progress !== undefined && (
            <div className="mt-4 h-1 bg-paper-2"><div className="h-full bg-chilli" style={{ width: `${Math.min(100, Math.max(0, data.progress))}%` }} /></div>
          )}
          {error && <p className="mt-2 text-[13px] text-danger">Couldn&apos;t refresh the status. Your order isn&apos;t affected.</p>}
        </div>

        <a href={orderId ? `https://www.swiggy.com/track-order/${encodeURIComponent(orderId)}` : "https://www.swiggy.com"} target="_blank" rel="noreferrer" className="flex h-12 items-center justify-center rounded-full bg-chilli text-[14px] font-semibold text-card">
          Open in Swiggy
        </a>
        <div className="mt-2 flex">
          <button onClick={sendReport} disabled={report === "sending" || report === "sent"} className="h-11 flex-1 text-[13px] text-ink-2">
            {report === "sent" ? "Reported to Swiggy" : report === "failed" ? "Couldn't report. Try again" : report === "sending" ? "Sending…" : "Report a problem"}
          </button>
          <button onClick={onClose} className="h-11 flex-1 text-[13px] text-ink-2">Stop tracking here</button>
        </div>
        <SwiggyAttribution variant="powered-by" className="mt-3" />
      </div>
    </div>
  );
}
