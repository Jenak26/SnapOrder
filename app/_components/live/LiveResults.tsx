"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { ArrowUpRight, Star } from "lucide-react";
import { useLiveStore } from "@/app/_lib/liveStore";
import type { AnalyzeImageResult } from "@/app/_lib/types";
import type { LiveSearch } from "@/app/_lib/swiggy/types";
import SectionHead from "../SectionHead";
import SwiggyAttribution from "../SwiggyAttribution";
import LiveMenu, { type MenuTarget } from "./LiveMenu";

/** Real Swiggy results. Replaces the two sample sections in live mode. */
export default function LiveResults({ analysis }: { analysis: AnalyzeImageResult | null }) {
  const connected = useLiveStore((s) => s.connected);
  const addressId = useLiveStore((s) => s.addressId);
  const [found, setFound] = useState<{ key: string; data?: LiveSearch; error?: string } | null>(null);
  const [menu, setMenu] = useState<MenuTarget | null>(null);
  const [attempt, setAttempt] = useState(0);

  const dish = analysis?.dish_name;
  const key = dish && connected && addressId ? `${dish}|${addressId}|${attempt}` : null;

  useEffect(() => {
    if (!key || !dish || !addressId) return;
    const controller = new AbortController();
    fetch(`/api/search?query=${encodeURIComponent(dish)}&addressId=${encodeURIComponent(addressId)}`, {
      signal: controller.signal,
    })
      .then(async (r) => {
        const body = await r.json();
        setFound(r.ok ? { key, data: body } : { key, error: body.error });
      })
      .catch(() => {
        if (!controller.signal.aborted) setFound({ key, error: "Network problem. Please try again." });
      });
    return () => controller.abort();
  }, [key, dish, addressId]);

  const current = found?.key === key ? found : null;
  const data = current?.data;

  let notice: React.ReactNode = null;
  if (!dish) {
    notice = <p>Take or upload a food photo above, and open kitchens near you will appear here.</p>;
  } else if (connected === false) {
    notice = (
      <>
        <p>Looks like {dish}. Connect your Swiggy account to see who delivers it to you.</p>
        <button
          onClick={() => (window.location.href = "/api/auth/login")}
          className="btn-press mt-6 rounded-full bg-chilli px-7 py-4 text-[15px] font-semibold text-card hover:bg-chilli-2"
        >
          Connect Swiggy
        </button>
      </>
    );
  } else if (connected && !addressId) {
    notice = <p>Choose a delivery address to see who delivers {dish}.</p>;
  } else if (current?.error) {
    notice = (
      <>
        <p>{current.error}</p>
        <button
          onClick={() => setAttempt((n) => n + 1)}
          className="mt-6 h-11 rounded-full border border-ink px-6 text-[14px] font-semibold text-ink"
        >
          Try again
        </button>
      </>
    );
  } else if (!data) {
    notice = <p>Searching Swiggy for {dish}…</p>;
  } else if (data.restaurants.length === 0 && data.dishes.length === 0) {
    notice = <p>No open kitchen is delivering {dish} to this address right now.</p>;
  }

  return (
    <section id="demo" className="relative px-5 py-24 sm:py-32 lg:px-10">
      <div className="mx-auto max-w-[1400px]">
        <SectionHead
          index="02"
          eyebrow="Your results"
          title={
            dish ? (
              <>Who delivers <span className="display-em">{dish.toLowerCase()}</span></>
            ) : (
              <>Your <span className="display-em">matches.</span></>
            )
          }
        />
        <SwiggyAttribution variant="powered-by" className="mb-8" />

        {notice && (
          <div className="border border-rule bg-card px-6 py-16 text-center text-[15px] leading-relaxed text-ink-2" role="status">
            {notice}
          </div>
        )}

        {!notice && data && data.dishes.length > 0 && (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.dishes.slice(0, 9).map((d) => (
              <li key={`${d.restaurantId}-${d.id}`}>
                <button
                  onClick={() => setMenu({ id: d.restaurantId, name: d.restaurantName, query: d.name })}
                  className="flex h-full w-full items-center gap-4 border border-rule bg-card p-3 text-left transition-colors hover:border-ink"
                >
                  <Thumb src={d.image} />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 block text-[15px] font-medium leading-snug text-ink">{d.name}</span>
                    <span className="mt-1 block truncate text-[12px] text-ink-2">{d.restaurantName}</span>
                    <span className="mono mt-1.5 block text-[12px] text-ink">
                      {[d.price !== undefined && `₹${d.price}`, d.etaMinutes !== undefined && `${d.etaMinutes} min`]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <ArrowUpRight size={16} className="shrink-0 text-ink-3" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <div id="restaurants" className="scroll-mt-24">
          {!notice && data && data.restaurants.length > 0 && (
            <>
              <h3 className="serif mb-5 mt-14 text-[26px] text-ink">Open kitchens</h3>
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {data.restaurants.map((r) => (
                  <li key={r.id}>
                    <button
                      onClick={() => setMenu({ id: r.id, name: r.name, query: dish })}
                      className="flex h-full w-full items-center gap-4 border border-rule bg-card p-3 text-left transition-colors hover:border-ink"
                    >
                      <Thumb src={r.image} />
                      <span className="min-w-0 flex-1">
                        <span className="serif block text-[18px] leading-tight text-ink">{r.name}</span>
                        <span className="mt-1 block truncate text-[12px] text-ink-2">{r.cuisine}</span>
                        <span className="mono mt-1.5 flex flex-wrap items-center gap-x-2 text-[12px] text-ink">
                          {r.rating !== undefined && (
                            <span className="inline-flex items-center gap-1">
                              <Star size={11} className="fill-turmeric text-turmeric" />
                              {r.rating}
                            </span>
                          )}
                          {r.eta && <span>{r.eta}</span>}
                          {r.distanceKm !== undefined && <span>{r.distanceKm} km</span>}
                        </span>
                      </span>
                      <ArrowUpRight size={16} className="shrink-0 text-ink-3" />
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
      <LiveMenu key={menu ? `${menu.id}|${menu.query}` : "closed"} target={menu} onClose={() => setMenu(null)} />
    </section>
  );
}

function Thumb({ src }: { src?: string }) {
  return (
    <span className="relative block h-20 w-20 shrink-0 overflow-hidden bg-paper-2">
      {/* Unoptimised: Swiggy's image hosts aren't fixed, and these are thumbnails. */}
      {src && <Image src={src} alt="" fill unoptimized sizes="80px" className="object-cover" />}
    </span>
  );
}
