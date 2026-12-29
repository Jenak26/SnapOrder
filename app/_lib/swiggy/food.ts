import { createHash } from "node:crypto";
import { type CallTool, type Json, SwiggyError, isRecord } from "./client";
import { ORDER_CAP } from "./config";
import type {
  CheckoutResult,
  LiveAddress,
  LiveCart,
  LiveCartItem,
  LiveMenuItem,
  LiveMenuSection,
  LiveSearch,
  LiveTracking,
  LiveVariantGroup,
  VariantChoice,
  VariantFormat,
} from "./types";

// ── Reading loosely-typed responses ──────────────────────
// Missing values stay missing. A made-up rating, price or ETA is worse than none.

const str = (v: unknown) =>
  typeof v === "string" && v ? v : typeof v === "number" ? String(v) : undefined;
const num = (v: unknown) => {
  const n = typeof v === "string" && v.trim() ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
};
const rows = (v: unknown): Json[] => (Array.isArray(v) ? v.filter(isRecord) : []);
const stocked = (v: unknown) => v === undefined || v === null || Boolean(Number(v));

// ── Addresses ────────────────────────────────────────────

export async function getAddresses(call: CallTool) {
  const addresses: LiveAddress[] = [];
  let suggestedId: string | undefined;

  for (let page = 1; page <= 5; page++) {
    const data = await call("get_addresses", { page });
    // Phone numbers are deliberately dropped here.
    for (const a of rows(data.addresses)) {
      const id = str(a.id);
      if (!id) continue;
      addresses.push({
        id,
        label: str(a.addressTag) ?? str(a.addressCategory) ?? "Saved address",
        line: str(a.addressLine) ?? "",
      });
    }
    if (page === 1 && isRecord(data.resolution)) {
      suggestedId = str(data.resolution.defaultAddressId);
    }
    if (!isRecord(data.pagination) || data.pagination.hasMore !== true) break;
  }
  return { addresses, suggestedId };
}

// ── Discovery ────────────────────────────────────────────

export type Place = { addressId: string } | { latitude: number; longitude: number };

export async function searchRestaurants(
  call: CallTool,
  query: string,
  place: Place
): Promise<LiveSearch> {
  const data = await call("search_restaurants", { query, ...place });

  const all = rows(data.restaurants);
  const closed = new Set(
    all.filter((r) => r.availabilityStatus !== "OPEN").map((r) => str(r.id))
  );

  return {
    restaurants: all
      .filter((r) => str(r.id) && r.availabilityStatus === "OPEN")
      .map((r) => ({
        id: str(r.id)!,
        name: str(r.name) ?? "Restaurant",
        cuisine: Array.isArray(r.cuisines) ? r.cuisines.join(", ") : undefined,
        area: str(r.areaName),
        rating: num(r.avgRating),
        ratings: str(r.totalRatings),
        distanceKm: num(r.distanceKm),
        eta: str(r.deliveryTimeRange) ?? (num(r.deliveryTimeMinutes) ? `${r.deliveryTimeMinutes} min` : undefined),
        costForTwo: str(r.costForTwo),
        offer: str(r.offer),
        image: str(r.imageUrl),
      })),
    dishes: rows(data.dishes)
      .filter(
        (d) =>
          str(d.id) && str(d.restaurantId) && d.inStock !== false && !closed.has(str(d.restaurantId))
      )
      .map((d) => ({
        id: str(d.id)!,
        name: str(d.name) ?? "Dish",
        price: num(d.price),
        isVeg: typeof d.isVeg === "boolean" ? d.isVeg : undefined,
        image: str(d.imageUrl),
        restaurantId: str(d.restaurantId)!,
        restaurantName: str(d.restaurantName) ?? "Restaurant",
        rating: num(d.restaurantRating),
        etaMinutes: num(d.deliveryTimeMinutes),
      })),
  };
}

function variantGroups(item: Json): { format?: VariantFormat; groups: LiveVariantGroup[] } {
  const option = (v: Json) => ({
    id: str(v.id)!,
    name: str(v.name) ?? "Option",
    price: num(v.price),
    isDefault: Number(v.default) === 1,
    inStock: stocked(v.inStock),
    dependsOn:
      isRecord(v.dependsOn) && str(v.dependsOn.groupId) && str(v.dependsOn.variationId)
        ? { groupId: str(v.dependsOn.groupId)!, variationId: str(v.dependsOn.variationId)! }
        : undefined,
  });

  const v2 = rows(item.variantsV2).filter((g) => str(g.groupId));
  if (v2.length > 0) {
    return {
      format: "variantsV2",
      groups: v2.map((g) => ({
        groupId: str(g.groupId)!,
        name: str(g.name) ?? "Choose one",
        options: rows(g.variations).filter((v) => str(v.id)).map(option),
      })),
    };
  }

  const legacy = rows(item.variations).filter((v) => str(v.id) && str(v.groupId));
  if (legacy.length === 0) return { groups: [] };
  const byGroup = new Map<string, LiveVariantGroup>();
  for (const v of legacy) {
    const groupId = str(v.groupId)!;
    const group = byGroup.get(groupId) ?? { groupId, name: "Choose one", options: [] };
    group.options.push(option(v));
    byGroup.set(groupId, group);
  }
  return { format: "variants", groups: [...byGroup.values()] };
}

/** `detailed` items come from search_menu, which carries variants and add-ons. */
function menuItem(raw: Json, detailed: boolean): LiveMenuItem | null {
  const id = str(raw.menu_item_id) ?? str(raw.id);
  if (!id) return null;
  const { format, groups } = variantGroups(raw);
  return {
    id,
    name: str(raw.name) ?? "Dish",
    description: str(raw.description),
    price: num(raw.price),
    isVeg: typeof raw.isVeg === "boolean" ? raw.isVeg : undefined,
    rating: str(raw.rating),
    image: str(raw.imageUrl),
    bestseller: raw.isBestseller === true,
    inStock: stocked(raw.inStock),
    needsDetails: !detailed && (raw.hasVariants === true || raw.hasAddons === true),
    requiresAddon:
      rows(raw.addons).some((g) => (num(g.minAddons) ?? 0) > 0) ||
      (detailed && raw.hasVariants === true && groups.length === 0),
    priceModel:
      raw.priceModel === "additive" || raw.priceModel === "combination" ? raw.priceModel : undefined,
    variantFormat: format,
    variantGroups: groups,
  };
}

const present = <T,>(v: T | null): v is T => v !== null;

export async function searchMenu(
  call: CallTool,
  input: { query: string; restaurantId: string; place: Place }
): Promise<LiveMenuItem[]> {
  const data = await call("search_menu", {
    query: input.query,
    restaurantIdOfAddedItem: input.restaurantId,
    ...input.place,
  });
  return rows(data.items)
    .filter((i) => !str(i.restaurant_id) || str(i.restaurant_id) === input.restaurantId)
    .map((i) => menuItem(i, true))
    .filter(present);
}

export async function getMenu(
  call: CallTool,
  input: { restaurantId: string; place: Place; page: number }
): Promise<{ sections: LiveMenuSection[]; hasMore: boolean }> {
  const data = await call("get_restaurant_menu", {
    restaurantId: input.restaurantId,
    page: input.page,
    ...input.place,
  });

  const section = (c: Json, prefix = ""): LiveMenuSection => ({
    name: prefix + (str(c.title) ?? "Menu"),
    items: rows(c.items).map((i) => menuItem(i, false)).filter(present),
  });
  const sections = rows(data.categories).flatMap((c) =>
    Array.isArray(c.subcategories)
      ? rows(c.subcategories).map((s) => section(s, `${str(c.title) ?? "Menu"} · `))
      : [section(c)]
  );
  return { sections: sections.filter((s) => s.items.length > 0), hasMore: data.hasMore === true };
}

// ── Cart ─────────────────────────────────────────────────

function normaliseCart(payload: Json, addressId: string): LiveCart {
  const cart = isRecord(payload.data) ? payload.data : payload;
  const pricing = isRecord(cart.pricing) ? cart.pricing : {};
  const offers = isRecord(cart.offers) ? cart.offers : {};
  const restaurant = isRecord(cart.restaurant) ? cart.restaurant : {};

  const items: LiveCartItem[] = rows(cart.items).map((i) => ({
    id: str(i.menu_item_id) ?? "",
    name: str(i.name) ?? "Item",
    quantity: num(i.quantity) ?? 0,
    total: num(i.final_price) ?? num(i.total) ?? 0,
    inStock: i.in_stock !== false,
    variants: rows(i.variants).map((v) => ({
      groupId: str(v.group_id) ?? str(v.groupId) ?? "",
      variationId: str(v.variation_id) ?? str(v.variationId) ?? str(v.id) ?? "",
    })),
    options: [...rows(i.variants), ...rows(i.addons)].map((o) => str(o.name)).filter((n) => n !== undefined),
    hasAddons: rows(i.addons).length > 0,
  }));

  const toPay = num(pricing.to_pay);
  if (items.length > 0 && toPay === undefined) {
    throw new SwiggyError("Swiggy did not return a total for this cart.", "transient");
  }

  // A coupon is only applied when it actually takes money off; otherwise
  // Swiggy is just suggesting it.
  const discount = num(offers.coupon_discount) ?? 0;
  const body = {
    restaurantId: str(restaurant.id),
    restaurantName: str(restaurant.name),
    items,
    itemCount: items.reduce((sum, i) => sum + i.quantity, 0),
    itemTotal: num(pricing.item_total) ?? 0,
    delivery: num(pricing.delivery_charge) ?? 0,
    taxes: num(pricing.taxes_and_charges) ?? 0,
    discount,
    coupon: discount > 0 ? str(offers.coupon_applied) : undefined,
    toPay: toPay ?? 0,
  };
  // The name is excluded because Swiggy doesn't always return it.
  const version = createHash("sha256")
    .update(JSON.stringify({ ...body, restaurantName: undefined, addressId }))
    .digest("hex")
    .slice(0, 20);
  return { version, ...body };
}

export async function getCart(call: CallTool, addressId: string, restaurantName?: string) {
  let payload: Json;
  try {
    payload = await call("get_food_cart", { addressId, restaurantName });
  } catch (error) {
    // An empty or lapsed cart can come back as an error rather than no items.
    const isEmpty =
      error instanceof SwiggyError &&
      error.kind === "rejected" &&
      /\bcart\b.*\b(empty|expired|not found)\b|\b(empty|no)\b.*\bcart\b/i.test(error.message);
    if (!isEmpty) throw error;
    payload = { data: { items: [] } };
  }
  return { cart: normaliseCart(payload, addressId), payload };
}

export type CartChange = {
  addressId: string;
  restaurantId: string;
  restaurantName?: string;
  itemId: string;
  itemName: string;
  quantity: number;
  variants?: VariantChoice[];
  /** The user has agreed to lose a cart from another restaurant. */
  replaceCart?: boolean;
};

export type CartChangeResult =
  | { status: "updated"; cart: LiveCart }
  | { status: "conflict"; cart: LiveCart };

const sameVariants = (a: VariantChoice[], b: VariantChoice[]) => {
  const key = (list: VariantChoice[]) =>
    list.map((v) => `${v.groupId}:${v.variationId}`).sort().join("|");
  return key(a) === key(b);
};

/**
 * Sets one line's quantity. Swiggy's update replaces the entire cart, so the
 * current cart is read first and every other line is sent back unchanged.
 */
export async function changeCart(call: CallTool, change: CartChange): Promise<CartChangeResult> {
  const { addressId, restaurantId, restaurantName } = change;
  const { cart: current } = await getCart(call, addressId, restaurantName);

  const sameRestaurant = current.restaurantId === restaurantId;
  if (current.items.length > 0 && !sameRestaurant && !change.replaceCart) {
    return { status: "conflict", cart: current };
  }

  const variants = change.variants ?? [];
  const keep = sameRestaurant ? current.items : [];
  const isTarget = (i: LiveCartItem) =>
    i.id === change.itemId && sameVariants(i.variants, variants);

  const lines: { id: string; name: string; quantity: number; variants: VariantChoice[] }[] = [];
  for (const item of keep) {
    if (isTarget(item)) continue;
    lines.push(item);
  }
  // Rebuilding the cart would drop add-ons chosen in the Swiggy app.
  if (keep.some((i) => i.hasAddons && !(isTarget(i) && change.quantity === 0))) {
    throw new SwiggyError(
      "This cart has add-ons that SnapOrder can't edit yet. Please change it in the Swiggy app.",
      "rejected"
    );
  }
  if (change.quantity > 0) {
    lines.push({ id: change.itemId, name: change.itemName, quantity: change.quantity, variants });
  }

  if (lines.length === 0) {
    await call("flush_food_cart");
    return { status: "updated", cart: (await getCart(call, addressId)).cart };
  }

  const cartItems: Json[] = [];
  for (const line of lines) {
    const entry: Json = { menu_item_id: line.id, quantity: line.quantity };
    if (line.variants.length > 0) {
      // The cart doesn't say which variant format an item uses; the menu does.
      const matches = await searchMenu(call, {
        query: line.name,
        restaurantId,
        place: { addressId },
      });
      const format = matches.find((m) => m.id === line.id)?.variantFormat;
      if (!format) {
        throw new SwiggyError(
          `Swiggy no longer lists the options for ${line.name}. Please choose it again.`,
          "rejected"
        );
      }
      entry[format] = line.variants.map((v) => ({
        group_id: v.groupId,
        variation_id: v.variationId,
      }));
    }
    cartItems.push(entry);
  }

  const updated = await call("update_food_cart", {
    addressId,
    restaurantId,
    restaurantName,
    cartItems,
  });
  const issue = isRecord(updated.data) ? updated.data.modifier_issue : updated.modifier_issue;
  if (str(issue)) throw new SwiggyError(str(issue)!, "rejected");

  return { status: "updated", cart: (await getCart(call, addressId, restaurantName)).cart };
}

// ── Coupons ──────────────────────────────────────────────

export async function getCoupons(call: CallTool, addressId: string, restaurantId: string) {
  const data = await call("fetch_food_coupons", { addressId, restaurantId });
  return rows(data.coupon_sections)
    .flatMap((s) => rows(s.coupons))
    .filter((c) => c.applicable === true && str(c.id))
    .map((c) => ({ code: str(c.id)!, title: str(c.title), description: str(c.description) }));
}

export async function applyCoupon(call: CallTool, addressId: string, code: string) {
  await call("apply_food_coupon", { couponCode: code, addressId });
  return (await getCart(call, addressId)).cart;
}

// ── Checkout ─────────────────────────────────────────────

const isCash = (method?: string) => /^(cash|cod)\b/i.test(method ?? "");

/** The cash method exactly as Swiggy names it, or undefined if not offered. */
async function cashMethod(call: CallTool, cartPayload: Json, addressId: string) {
  if (Array.isArray(cartPayload.availablePaymentMethods)) {
    return cartPayload.availablePaymentMethods.map(str).find(isCash);
  }
  const options = await call("get_payment_options", { addressId });
  if (!isRecord(options.cod) || options.cod.available !== true) return undefined;
  return isCash(str(options.cod.id)) ? str(options.cod.id) : "Cash";
}

async function activeOrders(call: CallTool, addressId: string) {
  const data = await call("get_food_orders", { addressId, activeOnly: true, orderCount: 15 });
  return rows(data.orders);
}

const UNCERTAIN =
  "We couldn't confirm whether your order went through. Check your orders in the Swiggy app before trying again.";

/**
 * Places the cart the user just confirmed, once.
 *
 * Swiggy does not de-duplicate orders, so place_food_order is never retried. If
 * the answer is unclear we look for a new active order, and if there isn't one
 * we say we don't know. Absence from that list is not proof of failure.
 */
export async function checkout(
  call: CallTool,
  input: { addressId: string; cartVersion: string },
  settleMs = 2500
): Promise<CheckoutResult> {
  const { addressId } = input;
  const { cart, payload } = await getCart(call, addressId);

  if (cart.items.length === 0) {
    return { status: "blocked", message: "Your Swiggy cart is empty. Please add your items again." };
  }
  if (cart.version !== input.cartVersion) {
    return {
      status: "changed",
      message: "Your cart changed on Swiggy. Please check it again before ordering.",
      cart,
    };
  }
  if (cart.items.some((i) => !i.inStock)) {
    return { status: "blocked", message: "Something in your cart is out of stock. Please remove it to continue." };
  }
  if (cart.toPay > ORDER_CAP) {
    return { status: "blocked", message: `Orders here are limited to ₹${ORDER_CAP}. Please remove an item to continue.` };
  }
  const paymentMethod = await cashMethod(call, payload, addressId);
  if (!paymentMethod) {
    return {
      status: "blocked",
      message: "Swiggy isn't offering pay on delivery for this cart. You can finish this order in the Swiggy app.",
    };
  }

  const before = new Set((await activeOrders(call, addressId)).map((o) => str(o.orderId)));

  try {
    const order = await call("place_food_order", { addressId, paymentMethod }, { retry: false });
    if (order.normalizedStatus !== "success") return { status: "uncertain", message: UNCERTAIN };
    return {
      status: "placed",
      orderId: str(order.orderId) ?? null,
      restaurantName: str(order.restaurantName) ?? cart.restaurantName ?? null,
      eta: str(order.estimatedDelivery) ?? null,
      total: num(order.totalAmount) ?? str(order.totalAmount) ?? null,
    };
  } catch (error) {
    if (error instanceof SwiggyError && error.kind !== "transient") throw error;

    await new Promise((resolve) => setTimeout(resolve, settleMs));
    try {
      const found = (await activeOrders(call, addressId)).find(
        (o) =>
          str(o.orderId) &&
          !before.has(str(o.orderId)) &&
          (!cart.restaurantId || str(o.restaurantId) === cart.restaurantId)
      );
      if (found) {
        return {
          status: "placed",
          orderId: str(found.orderId)!,
          restaurantName: str(found.restaurantName) ?? null,
          eta: null,
          total: str(found.orderTotal) ?? null,
        };
      }
    } catch {
      // Still don't know.
    }
    return { status: "uncertain", message: UNCERTAIN };
  }
}

// ── Tracking ─────────────────────────────────────────────

export async function trackOrder(call: CallTool, orderId: string): Promise<LiveTracking> {
  const data = await call("track_food_order", { orderId });
  const order = rows(data.orders).find((o) => str(o.orderId) === orderId);
  if (!order) return { found: false };
  return {
    found: true,
    title: str(order.title),
    subtitle: str(order.subtitle),
    eta: str(order.etaText),
    status: str(order.orderStatus),
    progress: num(str(order.progressPercentage)?.replace("%", "")),
  };
}
