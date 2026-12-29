/**
 * End-to-end check of live mode against the local Swiggy stub. Runs the built
 * app, so `npm run build` first. Places no real orders.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { startStub } from "./swiggy-stub.mjs";

const STUB = "http://localhost:4011";
const APP = "http://localhost:3111";
const stub = await startStub(4011);
const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", "3111"], {
  env: {
    ...process.env,
    NODE_ENV: "production",
    RESTAURANT_DATA_PROVIDER: "swiggy",
    NEXT_PUBLIC_MOCK_MODE: "",
    SWIGGY_BASE_URL: STUB,
    SWIGGY_CLIENT_ID: "",
    SWIGGY_REDIRECT_URI: `${APP}/api/auth/callback`,
    SESSION_SECRET: "test-only-secret-test-only-secret-00",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let output = "";
app.stdout.on("data", (d) => (output += d));
app.stderr.on("data", (d) => (output += d));

const jar = new Map();
async function http(path, { method = "GET", body, cookies = true } = {}) {
  const res = await fetch(path.startsWith("http") ? path : APP + path, {
    method,
    redirect: "manual",
    headers: {
      ...(body && { "Content-Type": "application/json" }),
      ...(cookies && { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") }),
    },
    body: body && JSON.stringify(body),
  });
  for (const c of cookies ? res.headers.getSetCookie() : []) {
    const [pair] = c.split(";");
    const at = pair.indexOf("=");
    const value = pair.slice(at + 1);
    if (value) jar.set(pair.slice(0, at), value);
    else jar.delete(pair.slice(0, at));
  }
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, location: res.headers.get("location") };
}
const control = async (body = {}) => (await (await fetch(`${STUB}/__test`, { method: "POST", body: JSON.stringify(body) })).json());
const login = async () => {
  const start = await http("/api/auth/login");
  assert.ok(start.location.startsWith(`${STUB}/auth/authorize`), start.location);
  const consent = await http(start.location, { cookies: false });
  return http(consent.location);
};
const line = (over = {}) => ({ addressId: "A1", restaurantId: "R1", restaurantName: "Stub Biryani House", itemId: "M1", itemName: "Chicken Biryani", quantity: 1, ...over });
const setItem = (over) => http("/api/cart", { method: "POST", body: line(over) });
const order = (cartVersion, addressId = "A1") => http("/api/checkout", { method: "POST", body: { addressId, cartVersion } });

const tests = {
  "signed-out visitors get no data": async () => {
    for (const path of ["/api/addresses", "/api/cart?addressId=A1", "/api/search?query=x&addressId=A1"]) {
      assert.equal((await http(path)).status, 401, path);
    }
    assert.equal((await order("x")).status, 401);
  },
  "callback rejects a forged state": async () => {
    await http("/api/auth/login");
    assert.match((await http("/api/auth/callback?code=x&state=forged")).location, /state_mismatch/);
  },
  "login completes and connects": async () => {
    assert.match((await login()).location, /auth=success/);
    assert.equal((await http("/api/auth/session")).json.isConnected, true);
  },
  "addresses never include phone numbers": async () => {
    const { json } = await http("/api/addresses");
    assert.equal(json.suggestedId, "A1");
    assert.equal(json.addresses.length, 2);
    assert.ok(!JSON.stringify(json).includes("9999999999"));
  },
  "search hides closed restaurants and their dishes": async () => {
    const { json } = await http("/api/search?query=biryani&addressId=A1");
    assert.deepEqual(json.restaurants.map((r) => r.id), ["R1", "R2"]);
    assert.deepEqual(json.dishes.map((d) => d.restaurantId), ["R1", "R2"]);
  },
  "menu flags options and required add-ons": async () => {
    const menu = (await http("/api/menu?restaurantId=R1&addressId=A1")).json;
    assert.equal(menu.sections[0].items.find((i) => i.id === "M2").needsDetails, true);
    const [sized] = (await http("/api/menu?restaurantId=R1&addressId=A1&query=paneer")).json.items;
    assert.equal(sized.variantGroups[0].options.length, 2);
    const [thali] = (await http("/api/menu?restaurantId=R1&addressId=A1&query=thali")).json.items;
    assert.equal(thali.requiresAddon, true);
  },
  "cart keeps other lines and variants when one changes": async () => {
    await setItem({ itemId: "M2", itemName: "Paneer Biryani", variants: [{ groupId: "G1", variationId: "V2" }] });
    const { json } = await setItem({ quantity: 2 });
    assert.equal(json.cart.items.length, 2);
    assert.deepEqual(json.cart.items[0].variants, [{ groupId: "G1", variationId: "V2" }]);
    assert.equal(json.cart.toPay, 219 + 80 + 498 + 50);
    assert.equal(json.cart.coupon, undefined, "a suggested coupon is not an applied one");
    assert.equal((await setItem({ quantity: 0 })).json.cart.items.length, 1);
    assert.equal((await setItem({ itemId: "M2", itemName: "Paneer Biryani", quantity: 0, variants: [{ groupId: "G1", variationId: "V2" }] })).json.cart.items.length, 0);
  },
  "switching restaurant asks before clearing": async () => {
    await setItem();
    const other = { restaurantId: "R2", itemId: "N1", itemName: "Hyderabadi Biryani" };
    assert.equal((await setItem(other)).status, 409);
    assert.equal((await control()).cart.restaurantId, "R1");
    assert.equal((await setItem({ ...other, replaceCart: true })).json.cart.restaurantId, "R2");
  },
  "a confirmed order is placed once and can be tracked": async () => {
    const { cart } = (await setItem()).json;
    const { json } = await order(cart.version);
    assert.equal(json.status, "placed");
    assert.equal((await control()).placeCalls, 1);
    const track = (await http(`/api/agent/track?orderId=${json.orderId}`)).json;
    assert.equal(track.eta, "28 mins");
    assert.equal((await order(cart.version)).json.status, "blocked", "re-submitting must not order again");
    assert.equal((await control()).placeCalls, 1);
  },
  "a price change needs a fresh confirmation": async () => {
    const { cart } = (await setItem()).json;
    await control({ scenario: { priceBump: 10 } });
    const { json } = await order(cart.version);
    assert.equal(json.status, "changed");
    assert.equal(json.cart.toPay, cart.toPay + 10);
    assert.equal((await control()).placeCalls, 0);
  },
  "confirmation is tied to the address": async () => {
    const { cart } = (await setItem()).json;
    assert.equal((await order(cart.version, "A2")).json.status, "changed");
    assert.equal((await control()).placeCalls, 0);
  },
  "carts over ₹1000 are blocked": async () => {
    const { cart } = (await setItem({ itemId: "M3", itemName: "Family Feast" })).json;
    assert.equal((await order(cart.version)).json.status, "blocked");
    assert.equal((await control()).placeCalls, 0);
  },
  "no order without pay on delivery": async () => {
    const { cart } = (await setItem()).json;
    await control({ scenario: { noCash: true } });
    assert.equal((await order(cart.version)).json.status, "blocked");
    assert.equal((await control()).placeCalls, 0);
  },
  "lost reply, order exists: recovered without reordering": async () => {
    const { cart } = (await setItem()).json;
    await control({ scenario: { place: "lost-placed" } });
    assert.equal((await order(cart.version)).json.status, "placed");
    const s = await control();
    assert.deepEqual([s.placeCalls, s.orders], [1, 1]);
  },
  "lost reply, no order found: reported as unknown, never retried": async () => {
    const { cart } = (await setItem()).json;
    await control({ scenario: { place: "lost-unplaced" } });
    assert.equal((await order(cart.version)).json.status, "uncertain");
    assert.equal((await control()).placeCalls, 1);
  },
  "a refusal shows Swiggy's reason": async () => {
    const { cart } = (await setItem()).json;
    await control({ scenario: { place: "reject" } });
    const { status, json } = await order(cart.version);
    assert.deepEqual([status, json.error], [422, "Restaurant is closed"]);
  },
  "rate limits are waited out": async () => {
    await control({ scenario: { busyOnce: "get_addresses" } });
    const started = Date.now();
    assert.equal((await http("/api/addresses")).status, 200);
    assert.ok(Date.now() - started >= 1000);
  },
  "expired access token refreshes silently": async () => {
    await control({ expireTokens: true });
    assert.equal((await http("/api/addresses")).status, 200);
  },
  "expired refresh token asks for a new login": async () => {
    await control({ expireTokens: true, expireRefresh: true });
    assert.equal((await http("/api/addresses")).status, 401);
  },
  "disconnect clears the session": async () => {
    await login();
    await http("/api/auth/logout");
    assert.equal((await http("/api/auth/session")).json.isConnected, false);
  },
  "tokens and addresses stay out of the logs": async () => {
    assert.ok(output.includes("mcp_tool_call"));
    assert.ok(!/Bearer|access_token|Test Street|9999999999/.test(output));
  },
};

let failed = 0;
try {
  for (let i = 0; ; i++) {
    try { await fetch(`${APP}/api/auth/session`); break; } catch {
      if (i > 60) throw new Error(`App did not start:\n${output}`);
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  for (const [name, run] of Object.entries(tests)) {
    await control({ reset: true });
    try { await run(); console.log(`ok    ${name}`); }
    catch (e) { failed++; console.log(`FAIL  ${name}\n      ${e.message.split("\n").slice(0, 6).join("\n      ")}`); }
  }
  console.log(`\n${Object.keys(tests).length - failed} passed, ${failed} failed`);
  if (failed) console.log(output.slice(-1500));
} finally {
  app.kill();
  stub.closeAllConnections();
  stub.close();
}
process.exitCode = failed ? 1 : 0;
