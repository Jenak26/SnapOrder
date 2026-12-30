"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Minus, Plus, X } from "lucide-react";
import { DOCK, useDockHeight } from "@/app/_hooks/useDockHeight";
import { useLiveStore } from "@/app/_lib/liveStore";
import { useOrderStore } from "@/app/_lib/orderStore";
import SwiggyAttribution from "../SwiggyAttribution";
import AddressPicker from "./AddressPicker";

const MAX_TOTAL = 1000;

/** The user's real Swiggy cart, with the only button in the app that places an order. */
export default function LiveCart() {
  const s = useLiveStore();
  const { cart, cartOpen, busy, uncertain, refreshCart, setCartOpen } = s;
  const setActiveOrder = useOrderStore((o) => o.setActiveOrder);
  // The version the user is confirming. Any change to the cart cancels it.
  const [confirming, setConfirming] = useState<string | null>(null);
  const bar = useRef<HTMLDivElement>(null);

  const count = cart?.itemCount ?? 0;
  const showBar = count > 0 && !cartOpen;
  useDockHeight(bar, "--dock-cart", showBar);

  // The cart may have been edited in the Swiggy app, so reopen with fresh data.
  useEffect(() => {
    if (cartOpen) void refreshCart();
  }, [cartOpen, refreshCart]);

  const address = s.addresses.find((a) => a.id === s.addressId);
  const isConfirming = Boolean(cart && confirming === cart.version && !uncertain);
  const overCap = (cart?.toPay ?? 0) > MAX_TOTAL;
  const soldOut = cart?.items.some((i) => !i.inStock) ?? false;

  const place = async () => {
    const order = await s.placeOrder();
    setConfirming(null);
    if (order) {
      setActiveOrder({
        orderId: order.orderId ?? "",
        restaurantName: order.restaurantName ?? "Your Swiggy order",
        live: true,
      });
    }
  };

  return (
    <>
      {showBar && (
        <div ref={bar} className="fixed inset-x-0 z-40 px-4 pb-4" style={{ bottom: DOCK.privacy }}>
          <button
            onClick={() => setCartOpen(true)}
            className="mx-auto flex h-14 w-full max-w-xl items-center gap-3 rounded-full bg-ink px-5 text-paper"
          >
            <span className="mono flex h-7 w-7 items-center justify-center rounded-full bg-chilli text-[11px] font-bold text-card">{count}</span>
            <span className="mono text-[14px] font-semibold">₹{cart!.toPay}</span>
            <span className="ml-auto flex items-center gap-2 text-[14px] font-semibold">View cart <ArrowRight size={15} /></span>
          </button>
        </div>
      )}

      {cartOpen && (
        <div className="fixed inset-0 z-[65]" role="dialog" aria-modal="true" aria-label="Your Swiggy cart">
          <div className="absolute inset-0 bg-ink/55" onClick={() => !busy && setCartOpen(false)} />
          <aside className="absolute inset-y-0 right-0 flex w-full max-w-[420px] flex-col bg-card">
            <header className="flex items-start justify-between border-b border-rule px-5 py-4">
              <div className="min-w-0">
                <h2 className="serif text-[26px] leading-none text-ink">Your cart</h2>
                {cart?.restaurantName && <p className="mt-1.5 truncate text-[13px] text-ink-2">{cart.restaurantName}</p>}
                <SwiggyAttribution variant="powered-by" className="mt-2" />
              </div>
              <button onClick={() => setCartOpen(false)} disabled={busy} aria-label="Close cart" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-rule text-ink">
                <X size={16} />
              </button>
            </header>

            <div className="flex-1 overflow-y-auto px-5 py-4">
              {s.connected === false ? (
                <div className="py-16 text-center">
                  <p className="text-[15px] text-ink-2">Connect Swiggy to see your cart.</p>
                  <a href="/api/auth/login" className="mt-5 inline-flex h-12 items-center rounded-full bg-chilli px-7 text-[14px] font-semibold text-card">Connect Swiggy</a>
                </div>
              ) : (
                <>
                  <AddressPicker id="cart-address" />
                  {count === 0 && (
                    <p role="status" className="py-16 text-center text-[15px] text-ink-2">{busy ? "Loading your cart…" : "Your Swiggy cart is empty."}</p>
                  )}
                  <ul className="mt-3">
                    {cart?.items.map((item, i) => {
                      const change = (quantity: number) =>
                        s.changeItem({
                          restaurantId: cart.restaurantId ?? "",
                          restaurantName: cart.restaurantName,
                          itemId: item.id,
                          itemName: item.name,
                          quantity,
                          variants: item.variants,
                        });
                      return (
                        <li key={`${item.id}-${i}`} className="flex items-center gap-3 border-b border-rule py-3 last:border-0">
                          <div className="min-w-0 flex-1">
                            <p className="text-[14px] font-medium leading-snug text-ink">{item.name}</p>
                            {item.options.length > 0 && <p className="mt-0.5 text-[12px] text-ink-2">{item.options.join(", ")}</p>}
                            <p className="mono mt-1 text-[12px] text-ink">₹{item.total}</p>
                            {!item.inStock && <p className="text-[12px] text-danger">Out of stock</p>}
                          </div>
                          <div className="flex items-center rounded-full border border-rule">
                            <button disabled={busy} onClick={() => change(item.quantity - 1)} aria-label={`One fewer ${item.name}`} className="flex h-11 w-11 items-center justify-center text-ink disabled:opacity-40"><Minus size={13} /></button>
                            <span className="mono w-5 text-center text-[13px] font-semibold text-ink">{item.quantity}</span>
                            <button disabled={busy} onClick={() => change(item.quantity + 1)} aria-label={`One more ${item.name}`} className="flex h-11 w-11 items-center justify-center text-ink disabled:opacity-40"><Plus size={13} /></button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </div>

            {(s.error || uncertain) && (
              <div role="alert" className="border-l-2 border-danger bg-chilli-tint px-5 py-3 text-[13px] leading-relaxed text-danger">
                {uncertain ?? s.error}
              </div>
            )}

            {cart && count > 0 && (
              <footer className="border-t border-rule px-5 py-4">
                <dl className="mono space-y-1.5 text-[12px] text-ink">
                  <Row k="Items" v={`₹${cart.itemTotal}`} />
                  <Row k="Delivery" v={`₹${cart.delivery}`} />
                  <Row k="Taxes and charges" v={`₹${cart.taxes}`} />
                  {cart.discount > 0 && <Row k={cart.coupon ? `Coupon ${cart.coupon}` : "Discount"} v={`-₹${cart.discount}`} />}
                  <div className="flex items-baseline justify-between pt-1">
                    <dt className="label label-ink">To pay</dt>
                    <dd className="numeral text-[28px] leading-none"><span className="mr-1">₹</span>{cart.toPay}</dd>
                  </div>
                </dl>

                {uncertain ? (
                  <button onClick={s.clearUncertain} className="mt-4 min-h-12 w-full rounded-full border border-ink px-4 py-2 text-[14px] font-semibold text-ink">
                    I checked Swiggy and there is no order
                  </button>
                ) : isConfirming ? (
                  <div className="mt-4">
                    <p className="text-[14px] leading-relaxed text-ink">
                      Order {count} item{count === 1 ? "" : "s"} for <strong>₹{cart.toPay}</strong> to <strong>{address?.label}</strong>, {address?.line}?
                    </p>
                    <p className="mt-1.5 text-[12px] leading-relaxed text-ink-2">This is a real order. Pay in the Swiggy app before it arrives, or pay on delivery.</p>
                    <button onClick={place} disabled={busy} className="mt-3 h-12 w-full rounded-full bg-chilli text-[15px] font-semibold text-card disabled:opacity-60">
                      {busy ? "Placing your order…" : `Place order for ₹${cart.toPay}`}
                    </button>
                    <button onClick={() => setConfirming(null)} disabled={busy} className="mt-2 h-11 w-full text-[14px] font-medium text-ink-2">Go back</button>
                  </div>
                ) : (
                  <>
                    {overCap && <p className="mt-3 text-[13px] text-danger">Orders here are limited to ₹{MAX_TOTAL}. Remove an item to continue.</p>}
                    <button
                      onClick={() => setConfirming(cart.version)}
                      disabled={busy || overCap || soldOut || !address}
                      className="mt-4 h-12 w-full rounded-full bg-chilli text-[15px] font-semibold text-card disabled:opacity-50"
                    >
                      Review order
                    </button>
                  </>
                )}
              </footer>
            )}
          </aside>
        </div>
      )}
    </>
  );
}

const Row = ({ k, v }: { k: string; v: string }) => (
  <div className="flex justify-between"><dt className="text-ink-2">{k}</dt><dd>{v}</dd></div>
);
