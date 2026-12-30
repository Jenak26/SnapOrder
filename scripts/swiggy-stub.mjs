/**
 * Local stand-in for Swiggy's OAuth and Food MCP endpoints, built from the
 * schemas at https://mcp.swiggy.com/builders/docs/reference/food/. It never
 * contacts Swiggy, so live mode can be exercised without placing real orders.
 *
 *   npm run stub   then run the app with SWIGGY_BASE_URL=http://localhost:4010
 */
import http from "node:http";
import { createHash, randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

const MENU = {
  R1: [
    { id: "M1", name: "Chicken Biryani", price: 249, isVeg: false },
    { id: "M2", name: "Paneer Biryani", price: 219, isVeg: true, sizes: true },
    { id: "M3", name: "Family Feast", price: 1100, isVeg: false },
    { id: "M4", name: "Build Your Own Thali", price: 199, isVeg: true, addons: true },
  ],
  R2: [{ id: "N1", name: "Hyderabadi Biryani", price: 299, isVeg: false }],
};
const NAMES = { R1: "Stub Biryani House", R2: "Stub Kitchen Two", R3: "Closed Kitchen" };
const SIZES = [{ groupId: "G1", name: "Size", variations: [
  { id: "V1", name: "Regular", price: 0, default: 1, inStock: 1 },
  { id: "V2", name: "Large", price: 80, inStock: 1 },
] }];

export function startStub(port = 4010) {
  const s = {
    cart: null, orders: [], placeCalls: 0, calls: [], codes: new Map(),
    valid: new Set(), refresh: new Set(), scenario: {},
  };

  const cartPayload = (addressId) => {
    if (!s.cart) return { data: { items: [], item_count: 0 }, addressId };
    const items = s.cart.items.map((l) => {
      const m = MENU[s.cart.restaurantId].find((x) => x.id === l.menu_item_id);
      const picked = (l.variantsV2 ?? []).map((v) => ({ ...v, ...SIZES[0].variations.find((o) => o.id === v.variation_id), id: undefined }));
      const total = (m.price + picked.reduce((n, v) => n + v.price, 0)) * l.quantity;
      return { menu_item_id: m.id, name: m.name, quantity: l.quantity, subtotal: total, total, final_price: total, in_stock: true, variants: picked, addons: [] };
    });
    const item_total = items.reduce((n, i) => n + i.total, 0) + (s.scenario.priceBump ?? 0);
    const fee = addressId === "A2" ? 60 : 30;
    const off = s.cart.coupon ? 50 : 0;
    return {
      addressId,
      availablePaymentMethods: s.scenario.noCash ? ["UPI"] : ["UPI", "Cash"],
      data: {
        restaurant: { id: s.cart.restaurantId, name: NAMES[s.cart.restaurantId] },
        items, item_count: items.length,
        pricing: { item_total, delivery_charge: fee, taxes_and_charges: 20, to_pay: item_total + fee + 20 - off },
        offers: { coupon_applied: "STUB50", coupon_discount: off },
      },
    };
  };
  const detailed = (r) => (m) => ({
    menu_item_id: m.id, name: m.name, price: m.price, isVeg: m.isVeg, inStock: 1, restaurant_id: r,
    hasVariants: !!m.sizes, hasAddons: !!m.addons, priceModel: m.sizes && "additive",
    variantsV2: m.sizes && SIZES,
    addons: m.addons && [{ groupId: "AG", groupName: "Pick a curry", minAddons: 1, choices: [{ id: "AC", name: "Dal", price: 0 }] }],
  });
  const refuse = (message) => { throw Object.assign(new Error(message), { domain: true }); };

  const tools = {
    get_addresses: () => ({
      addresses: [
        { id: "A1", addressLine: "12 Test Street, Pune", phoneNumber: "9999999999", addressCategory: "Home" },
        { id: "A2", addressLine: "34 Sample Road, Pune", phoneNumber: "9999999999", addressCategory: "Work" },
      ],
      pagination: { page: 1, hasMore: false, total: 2 }, resolution: { defaultAddressId: "A1" },
    }),
    search_restaurants: () => ({
      restaurants: Object.entries(NAMES).map(([id, name]) => ({ id, name, cuisines: ["Biryani"], avgRating: 4.3, distanceKm: 2.1, deliveryTimeRange: "30-35 mins", availabilityStatus: id === "R3" ? "CLOSED" : "OPEN" })),
      dishes: [
        ...["R1", "R2"].map((r) => ({ id: MENU[r][0].id, name: MENU[r][0].name, price: MENU[r][0].price, restaurantId: r, restaurantName: NAMES[r], inStock: true, deliveryTimeMinutes: 32 })),
        { id: "X", name: "Closed Biryani", price: 1, restaurantId: "R3", restaurantName: NAMES.R3, inStock: true },
      ],
    }),
    search_menu: (a) => {
      const items = MENU[a.restaurantIdOfAddedItem].filter((m) => m.name.toLowerCase().includes(a.query.toLowerCase()));
      return { items: items.map(detailed(a.restaurantIdOfAddedItem)) };
    },
    get_restaurant_menu: (a) => ({
      categories: [{ title: "Mains", items: MENU[a.restaurantId].map((m) => ({ id: m.id, name: m.name, price: m.price, isVeg: m.isVeg, inStock: 1, hasVariants: !!m.sizes, hasAddons: !!m.addons })) }],
      hasMore: false,
    }),
    update_food_cart: (a) => {
      for (const l of a.cartItems) {
        const m = MENU[a.restaurantId].find((x) => x.id === l.menu_item_id) ?? refuse("Invalid menu_item_id");
        if (m.sizes && !l.variantsV2?.length) refuse("Missing variant selection");
      }
      s.cart = { restaurantId: a.restaurantId, items: a.cartItems };
      return cartPayload(a.addressId);
    },
    flush_food_cart: () => ((s.cart = null), { success: true, message: "Cart cleared" }),
    get_food_cart: (a) => (a.addressId ? cartPayload(a.addressId) : refuse("Missing addressId")),
    fetch_food_coupons: () => ({ coupon_sections: [{ coupons: [{ id: "STUB50", title: "₹50 off", applicable: true }, { id: "NOPE", applicable: false }] }] }),
    apply_food_coupon: (a) => { if (a.couponCode !== "STUB50") refuse("Invalid coupon"); s.cart.coupon = a.couponCode; return cartPayload(a.addressId); },
    get_food_orders: () => ({ orders: s.orders }),
    place_food_order: (a) => {
      s.placeCalls++;
      if (a.paymentMethod !== "Cash") refuse("Invalid paymentMethod");
      if (s.scenario.place === "reject") refuse("Restaurant is closed");
      const drop = () => { throw Object.assign(new Error("lost"), { drop: true }); };
      if (s.scenario.place === "lost-unplaced") drop();
      const total = cartPayload(a.addressId).data.pricing.to_pay;
      const order = { orderId: `STUB${s.orders.length + 1}`, restaurantId: s.cart.restaurantId, restaurantName: NAMES[s.cart.restaurantId], orderTotal: String(total) };
      s.orders.push(order);
      s.cart = null;
      if (s.scenario.place === "lost-placed") drop();
      return { orderId: order.orderId, status: "CONFIRMED", normalizedStatus: "success", restaurantName: order.restaurantName, totalAmount: total, estimatedDelivery: "35 mins" };
    },
    track_food_order: (a) => ({ orders: s.orders.filter((o) => o.orderId === a.orderId).map((o) => ({ orderId: o.orderId, title: "Food is being prepared", subtitle: "Your order is in the kitchen", etaText: "28 mins", orderStatus: "PREPARING", progressPercentage: "40" })) }),
    report_error: () => ({ reportLink: "http://localhost/report", summary: "ok" }),
  };

  const issue = (res, expires_in = 432000) => {
    const access_token = randomUUID(), refresh_token = randomUUID();
    s.valid.add(access_token); s.refresh.add(refresh_token);
    send(res, 200, { access_token, refresh_token, expires_in, token_type: "Bearer" });
  };
  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, { "Content-Type": "application/json", ...headers });
    res.end(body === undefined ? undefined : JSON.stringify(body));
  };

  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, `http://localhost:${port}`);
    const body = raw ? JSON.parse(raw) : {};

    if (url.pathname === "/auth/register") return send(res, 201, { client_id: "stub-client" });
    if (url.pathname === "/auth/authorize") {
      const code = randomUUID();
      s.codes.set(code, { challenge: url.searchParams.get("code_challenge"), uri: url.searchParams.get("redirect_uri") });
      const back = new URL(url.searchParams.get("redirect_uri"));
      back.search = new URLSearchParams({ code, state: url.searchParams.get("state") });
      return send(res, 302, undefined, { Location: back.toString() });
    }
    if (url.pathname === "/auth/token") {
      if (body.grant_type === "refresh_token") {
        return s.refresh.delete(body.refresh_token) ? issue(res) : send(res, 400, { error: "invalid_grant" });
      }
      const saved = s.codes.get(body.code);
      s.codes.delete(body.code);
      const ok = saved && saved.uri === body.redirect_uri &&
        createHash("sha256").update(body.code_verifier).digest("base64url") === saved.challenge;
      return ok ? issue(res) : send(res, 400, { error: "invalid_grant" });
    }
    if (url.pathname === "/auth/logout") return send(res, 200, {});
    if (url.pathname === "/__test") {
      if (body.reset) Object.assign(s, { cart: null, orders: [], placeCalls: 0, calls: [], scenario: {} });
      if (body.scenario) s.scenario = body.scenario;
      if (body.expireTokens) s.valid.clear();
      if (body.expireRefresh) s.refresh.clear();
      return send(res, 200, { placeCalls: s.placeCalls, orders: s.orders.length, calls: s.calls, cart: s.cart });
    }
    if (url.pathname !== "/food") return send(res, 404, {});
    if (!s.valid.has((req.headers.authorization ?? "").replace("Bearer ", ""))) return send(res, 401, { error: "invalid_token" });
    if (req.method !== "POST") return send(res, 405, {});
    if (body.id === undefined) return send(res, 202);
    const reply = (result) => send(res, 200, { jsonrpc: "2.0", id: body.id, result });
    if (body.method === "initialize") {
      return reply({ protocolVersion: body.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "stub", version: "1" } });
    }
    const { name, arguments: args = {} } = body.params;
    s.calls.push(name);
    if (s.scenario.busyOnce === name) { s.scenario.busyOnce = null; return send(res, 429, {}, { "Retry-After": "1" }); }
    try {
      reply({ content: [{ type: "text", text: "Summary for a model, not JSON." }], structuredContent: tools[name](args) });
    } catch (e) {
      if (e.drop) return req.socket.destroy();
      reply({ isError: true, content: [{ type: "text", text: e.message }], structuredContent: { success: false, error: { message: e.message } } });
    }
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await startStub(Number(process.env.STUB_PORT) || 4010);
  console.log("Swiggy stub on http://localhost:4010");
}
