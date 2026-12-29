"use client";

import { useCallback, useEffect, useState } from "react";
import { Minus, Plus, X } from "lucide-react";
import { useLiveStore } from "@/app/_lib/liveStore";
import type { LiveMenuItem, LiveMenuSection, VariantChoice } from "@/app/_lib/swiggy/types";
import SwiggyAttribution from "../SwiggyAttribution";

export interface MenuTarget {
  id: string;
  name: string;
  query?: string;
}

const secondary =
  "h-11 w-full rounded-full border border-ink text-[14px] font-semibold text-ink disabled:opacity-50";

/** Mounted with a fresh `key` per restaurant, so state never leaks between menus. */
export default function LiveMenu({ target, onClose }: { target: MenuTarget | null; onClose: () => void }) {
  const { addressId, cart, busy, error, conflict, changeItem, dismissConflict } = useLiveStore();
  const [matches, setMatches] = useState<LiveMenuItem[]>([]);
  const [sections, setSections] = useState<LiveMenuSection[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(Boolean(target));
  const [problem, setProblem] = useState<string | null>(null);
  const [choosing, setChoosing] = useState<LiveMenuItem | null>(null);

  const request = useCallback(
    async (extra: Record<string, string>) => {
      const params = new URLSearchParams({ restaurantId: target!.id, addressId: addressId!, ...extra });
      const response = await fetch(`/api/menu?${params}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      return body;
    },
    [target, addressId]
  );

  const loadPage = useCallback(
    async (next: number) => {
      const body = await request({ page: String(next) });
      setSections((old) => (next === 1 ? body.sections : [...old, ...body.sections]));
      setHasMore(body.hasMore);
      setPage(next);
    },
    [request]
  );

  useEffect(() => {
    if (!target || !addressId) return;
    let cancelled = false;
    document.body.style.overflow = "hidden";
    (async () => {
      try {
        if (target.query) {
          const body = await request({ query: target.query });
          if (!cancelled) setMatches(body.items);
        }
        if (!cancelled) await loadPage(1);
      } catch (e) {
        if (!cancelled) setProblem(e instanceof Error && e.message ? e.message : "Couldn't load this menu.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      document.body.style.overflow = "";
    };
  }, [target, addressId, request, loadPage]);

  if (!target) return null;

  const inCart = (id: string) =>
    cart?.restaurantId === target.id ? cart.items.filter((i) => i.id === id) : [];

  const set = (item: LiveMenuItem, quantity: number, variants: VariantChoice[] = []) =>
    changeItem({
      restaurantId: target.id,
      restaurantName: target.name,
      itemId: item.id,
      itemName: item.name,
      quantity,
      variants,
    });

  const add = async (item: LiveMenuItem) => {
    if (item.variantGroups.length > 0) return setChoosing(item);
    if (!item.needsDetails) return void set(item, 1);
    // Browse results are compact; look the item up to learn its options.
    setLoading(true);
    setProblem(null);
    try {
      const body = await request({ query: item.name });
      const full = (body.items as LiveMenuItem[]).find((i) => i.id === item.id);
      if (!full || full.requiresAddon) {
        setProblem(`${item.name} needs choices SnapOrder can't make yet. Please order it in the Swiggy app.`);
      } else if (full.variantGroups.length > 0) setChoosing(full);
      else await set(full, 1);
    } catch (e) {
      setProblem(e instanceof Error && e.message ? e.message : "Couldn't load that item.");
    } finally {
      setLoading(false);
    }
  };

  const row = (item: LiveMenuItem) => {
    const lines = inCart(item.id);
    const qty = lines.reduce((sum, l) => sum + l.quantity, 0);
    const simple = lines.length === 1 && lines[0].variants.length === 0;
    return (
      <li key={item.id} className="flex items-start gap-4 border-b border-rule py-4 last:border-0">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] text-ink-3">
            {[item.isVeg === undefined ? null : item.isVeg ? "Veg" : "Non-veg", item.bestseller && "Bestseller"]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <h4 className="mt-0.5 text-[15px] font-medium leading-snug text-ink">{item.name}</h4>
          {item.price !== undefined && <p className="mono mt-1 text-[13px] text-ink">₹{item.price}</p>}
          {item.description && <p className="mt-1 line-clamp-2 text-[12px] text-ink-2">{item.description}</p>}
        </div>
        {!item.inStock ? (
          <span className="py-3 text-[12px] text-ink-3">Sold out</span>
        ) : item.requiresAddon ? (
          <span className="max-w-[110px] py-2 text-right text-[12px] text-ink-3">Order in the Swiggy app</span>
        ) : qty > 0 && simple ? (
          <div className="flex items-center rounded-full bg-chilli text-card">
            <button disabled={busy} onClick={() => set(item, qty - 1)} aria-label={`One fewer ${item.name}`} className="flex h-11 w-11 items-center justify-center disabled:opacity-50">
              <Minus size={14} />
            </button>
            <span className="mono w-5 text-center text-[13px] font-bold">{qty}</span>
            <button disabled={busy} onClick={() => set(item, qty + 1)} aria-label={`One more ${item.name}`} className="flex h-11 w-11 items-center justify-center disabled:opacity-50">
              <Plus size={14} />
            </button>
          </div>
        ) : (
          <button
            disabled={busy || loading}
            onClick={() => add(item)}
            aria-label={`Add ${item.name}`}
            className="h-11 min-w-[88px] rounded-full border border-ink bg-card px-4 text-[13px] font-bold text-chilli disabled:opacity-50"
          >
            {qty > 0 ? `Add (${qty})` : item.needsDetails || item.variantGroups.length > 0 ? "Choose" : "Add"}
          </button>
        )}
      </li>
    );
  };

  const message = problem ?? error;

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label={`${target.name} menu`}>
      <div className="absolute inset-0 bg-ink/55" onClick={onClose} />
      <div className="absolute inset-x-0 bottom-0 flex h-[90dvh] flex-col bg-card sm:left-auto sm:right-0 sm:top-0 sm:h-full sm:w-[500px]">
        <header className="flex items-start justify-between gap-4 border-b border-rule px-5 py-4">
          <div className="min-w-0">
            <h2 className="serif text-[24px] leading-tight text-ink">{target.name}</h2>
            <SwiggyAttribution variant="powered-by" className="mt-2" />
          </div>
          <button onClick={onClose} aria-label="Close menu" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-rule text-ink">
            <X size={16} />
          </button>
        </header>

        {message && <p role="alert" className="border-l-2 border-danger bg-chilli-tint px-5 py-3 text-[13px] text-danger">{message}</p>}

        <div className="flex-1 overflow-y-auto px-5 py-5">
          {matches.length > 0 && (
            <section className="mb-8">
              <h3 className="label label-ink">Matches for {target.query}</h3>
              <ul>{matches.map(row)}</ul>
            </section>
          )}
          {sections.map((s, i) => (
            <section key={`${s.name}-${i}`} className="mb-8">
              <h3 className="label label-ink">{s.name}</h3>
              <ul>{s.items.map(row)}</ul>
            </section>
          ))}
          {loading && <p role="status" className="py-6 text-center text-[13px] text-ink-2">Loading…</p>}
          {hasMore && !loading && (
            <button
              className={secondary}
              onClick={async () => {
                setLoading(true);
                await loadPage(page + 1).catch(() => setProblem("Couldn't load more of the menu."));
                setLoading(false);
              }}
            >
              Show more of the menu
            </button>
          )}
        </div>
      </div>

      {choosing && !conflict && (
        <VariantSheet
          item={choosing}
          busy={busy}
          onCancel={() => setChoosing(null)}
          onAdd={async (variants) => {
            const same = inCart(choosing.id).find(
              (l) =>
                l.variants.length === variants.length &&
                variants.every((v) => l.variants.some((x) => x.groupId === v.groupId && x.variationId === v.variationId))
            );
            await set(choosing, (same?.quantity ?? 0) + 1, variants);
            setChoosing(null);
          }}
        />
      )}

      {conflict && (
        <Sheet title="Clear your current cart?">
          <p className="text-[14px] leading-relaxed text-ink-2">
            Your Swiggy cart has {conflict.cart.itemCount} item{conflict.cart.itemCount === 1 ? "" : "s"} from{" "}
            {conflict.cart.restaurantName ?? "another restaurant"} (₹{conflict.cart.toPay}). Adding this will remove them.
          </p>
          <button
            disabled={busy}
            onClick={() => changeItem({ ...conflict.change, replaceCart: true })}
            className="mt-6 h-12 w-full rounded-full bg-chilli text-[14px] font-semibold text-card disabled:opacity-50"
          >
            Clear it and add this
          </button>
          <button onClick={dismissConflict} className={`mt-3 ${secondary}`}>Keep my cart</button>
        </Sheet>
      )}
    </div>
  );
}

function Sheet({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 z-10 flex items-end justify-center bg-ink/65 sm:items-center">
      <div className="max-h-[85dvh] w-full max-w-md overflow-y-auto bg-card p-6">
        <h3 className="serif mb-4 text-[24px] leading-tight text-ink">{title}</h3>
        {children}
      </div>
    </div>
  );
}

function VariantSheet({
  item,
  busy,
  onAdd,
  onCancel,
}: {
  item: LiveMenuItem;
  busy: boolean;
  onAdd: (variants: VariantChoice[]) => void;
  onCancel: () => void;
}) {
  const [picked, setPicked] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      item.variantGroups.flatMap((g) => {
        const preset = g.options.find((o) => o.isDefault && o.inStock);
        return preset ? [[g.groupId, preset.id]] : [];
      })
    )
  );

  /** An option tied to another group's choice is only valid alongside it. */
  const allowed = (o: LiveMenuItem["variantGroups"][number]["options"][number]) =>
    o.inStock && (!o.dependsOn || picked[o.dependsOn.groupId] === o.dependsOn.variationId);

  const complete = item.variantGroups.every((g) =>
    g.options.some((o) => o.id === picked[g.groupId] && allowed(o))
  );

  return (
    <Sheet title={item.name}>
      {item.variantGroups.map((g) => (
        <fieldset key={g.groupId} className="mb-5">
          <legend className="label mb-1">{g.name}</legend>
          {g.options.map((o) => (
            <label key={o.id} className={`flex min-h-11 items-center gap-3 text-[14px] ${allowed(o) ? "text-ink" : "text-ink-3"}`}>
              <input
                type="radio"
                name={g.groupId}
                className="h-5 w-5 accent-chilli"
                disabled={!allowed(o)}
                checked={picked[g.groupId] === o.id && allowed(o)}
                onChange={() => setPicked((p) => ({ ...p, [g.groupId]: o.id }))}
              />
              <span className="flex-1">{o.name}</span>
              {/* "additive" prices are extras on top of the item; otherwise they're the full price. */}
              {o.price ? <span className="mono">{item.priceModel === "additive" ? "+" : ""}₹{o.price}</span> : null}
            </label>
          ))}
        </fieldset>
      ))}
      <button
        disabled={!complete || busy}
        onClick={() => onAdd(item.variantGroups.map((g) => ({ groupId: g.groupId, variationId: picked[g.groupId] })))}
        className="h-12 w-full rounded-full bg-chilli text-[14px] font-semibold text-card disabled:opacity-50"
      >
        {busy ? "Adding…" : "Add to cart"}
      </button>
      <button onClick={onCancel} className={`mt-3 ${secondary}`}>Cancel</button>
    </Sheet>
  );
}
