"use client";

import { create } from "zustand";
import type { CheckoutResult, LiveAddress, LiveCart, VariantChoice } from "./swiggy/types";

const ADDRESS_KEY = "snaporder-address-id";

export interface CartChangeInput {
  restaurantId: string;
  restaurantName?: string;
  itemId: string;
  itemName: string;
  quantity: number;
  variants?: VariantChoice[];
  replaceCart?: boolean;
}

interface LiveState {
  /** null until we know whether the user is signed in to Swiggy. */
  connected: boolean | null;
  addresses: LiveAddress[];
  addressId: string | null;
  /** Swiggy's copy is the only cart. This is the last version it sent. */
  cart: LiveCart | null;
  cartOpen: boolean;
  busy: boolean;
  error: string | null;
  /** A change waiting for permission to clear another restaurant's cart. */
  conflict: { change: CartChangeInput; cart: LiveCart } | null;
  /** An order whose outcome is unknown. Blocks ordering until acknowledged. */
  uncertain: string | null;

  load: () => Promise<void>;
  selectAddress: (id: string) => void;
  refreshCart: () => Promise<void>;
  changeItem: (change: CartChangeInput) => Promise<boolean>;
  dismissConflict: () => void;
  placeOrder: () => Promise<Extract<CheckoutResult, { status: "placed" }> | null>;
  setCart: (cart: LiveCart) => void;
  setCartOpen: (open: boolean) => void;
  clearUncertain: () => void;
}

const OFFLINE = "Network problem. Please check your connection and try again.";

export const useLiveStore = create<LiveState>()((set, get) => {
  /** Shared handling for a failed response. */
  const fail = (status: number, body: { error?: string }) => {
    if (status === 401) set({ connected: false, addresses: [], cart: null });
    set({ error: body.error ?? "Something went wrong. Please try again." });
  };

  return {
    connected: null,
    addresses: [],
    addressId: null,
    cart: null,
    cartOpen: false,
    busy: false,
    error: null,
    conflict: null,
    uncertain: null,

    load: async () => {
      try {
        const session = await fetch("/api/auth/session").then((r) => r.json());
        if (!session.isConnected) {
          set({ connected: false });
          return;
        }
        set({ connected: true });

        const response = await fetch("/api/addresses");
        const body = await response.json();
        if (!response.ok) return fail(response.status, body);

        const addresses = body.addresses as LiveAddress[];
        const saved = sessionStorage.getItem(ADDRESS_KEY);
        const pick =
          addresses.find((a) => a.id === saved) ??
          addresses.find((a) => a.id === body.suggestedId) ??
          addresses[0];
        set({ addresses, addressId: pick?.id ?? null, error: null });
        await get().refreshCart();
      } catch {
        set({ error: OFFLINE });
      }
    },

    selectAddress: (id) => {
      sessionStorage.setItem(ADDRESS_KEY, id);
      // Fees depend on the address, so the old total no longer applies.
      set({ addressId: id, cart: null });
      void get().refreshCart();
    },

    refreshCart: async () => {
      const { addressId } = get();
      if (!addressId) return;
      set({ busy: true });
      try {
        const response = await fetch(`/api/cart?addressId=${encodeURIComponent(addressId)}`);
        const body = await response.json();
        if (get().addressId !== addressId) return; // superseded
        if (!response.ok) return fail(response.status, body);
        set({ cart: body.cart, error: null });
      } catch {
        set({ error: OFFLINE });
      } finally {
        set({ busy: false });
      }
    },

    changeItem: async (change) => {
      const { addressId, busy } = get();
      if (!addressId || busy) return false;
      set({ busy: true, error: null, conflict: null });
      try {
        const response = await fetch("/api/cart", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...change, addressId }),
        });
        const body = await response.json();
        if (response.status === 409) {
          set({ conflict: { change, cart: body.cart } });
          return false;
        }
        if (!response.ok) {
          fail(response.status, body);
          return false;
        }
        set({ cart: body.cart });
        return true;
      } catch {
        set({ error: OFFLINE });
        return false;
      } finally {
        set({ busy: false });
      }
    },

    dismissConflict: () => set({ conflict: null }),

    placeOrder: async () => {
      const { addressId, cart, busy, uncertain } = get();
      if (!addressId || !cart || busy || uncertain) return null;
      set({ busy: true, error: null });
      try {
        const response = await fetch("/api/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ addressId, cartVersion: cart.version }),
        });
        const body = await response.json();
        if (!response.ok) {
          // A 5xx from our own host may have cut off a request in flight.
          if (response.status >= 500 && !body.code) throw new Error("unclear");
          fail(response.status, body);
          return null;
        }
        const result = body as CheckoutResult;
        if (result.status === "placed") {
          set({ cart: null, cartOpen: false });
          return result;
        }
        if (result.status === "uncertain") set({ uncertain: result.message });
        else if (result.status === "changed") set({ cart: result.cart, error: result.message });
        else set({ error: result.message });
        return null;
      } catch {
        // The request may have reached Swiggy even though the reply didn't reach us.
        set({
          uncertain:
            "We lost connection while ordering. Check your orders in the Swiggy app before trying again.",
        });
        return null;
      } finally {
        set({ busy: false });
      }
    },

    setCart: (cart) => set({ cart }),
    setCartOpen: (cartOpen) => set({ cartOpen }),
    clearUncertain: () => {
      set({ uncertain: null });
      void get().refreshCart();
    },
  };
});
