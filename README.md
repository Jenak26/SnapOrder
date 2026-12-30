![Visitor Count](https://visitor-badge.laobi.icu/badge?page_id=Jenak26.SnapOrder)


# SnapOrder

Snap a photo of any dish. Find and order it on Swiggy in seconds.

`Next.js 16` `TypeScript` `Gemini 2.5 Flash` `Swiggy Food MCP` `OAuth 2.1 PKCE` `Vercel` `SSE Streaming`

## Demo

- 🚀 Live app → https://snap-order-six.vercel.app/

SnapOrder runs in one of two modes, fixed when the app is built:

- **Demo mode** (default): sample restaurants, a local cart and a simulated checkout. Nothing is ordered. Photo recognition and the chat agent still use Gemini.
- **Live mode**: real restaurants, menus, cart, orders and tracking through each visitor's own Swiggy account.

## How It Works

```text
Browser (Next.js on Vercel)
  ├── Photo       → POST /api/analyze-image → Gemini 2.5 Flash names the dish
  ├── Results     → GET  /api/search        → search_restaurants
  ├── Menu        → GET  /api/menu          → get_restaurant_menu / search_menu
  ├── Cart        → GET, POST /api/cart     → get_food_cart / update_food_cart
  ├── Checkout    → POST /api/checkout      → get_food_cart → place_food_order (once)
  ├── Tracking    → GET  /api/agent/track   → track_food_order
  ├── Chat (SSE)  → POST /api/agent/chat    → Gemini tool-use loop
  └── Login       → /api/auth/login → Swiggy OAuth 2.1 PKCE → /api/auth/callback
```

The Swiggy tools above apply to live mode. In demo mode the results come from sample data in the app.

## Features

- Dish identification from a photo (Gemini 2.5 Flash), with client-side WebP compression
- Search, menus and item options for the delivery address picked from the user's Swiggy account
- The user's real Swiggy cart, with a warning before another restaurant's items are cleared
- Chat agent with visible tool calls. In live mode it can search, edit the cart and apply coupons, but it cannot place an order: it opens the cart and the user taps the button
- Order tracking using Swiggy's own status wording
- Demo mode for presentations and development

### Ordering safeguards (live mode)

- Checkout accepts only the exact cart and address the user confirmed. If a price changes, they confirm again.
- `place_food_order` is sent once and never retried, because Swiggy does not de-duplicate orders. If the reply is lost, SnapOrder looks for the new order, and otherwise says the outcome is unknown.
- Other calls retry on temporary failures, within a 30 second budget.
- Pay on delivery only, with a ₹1000 limit per order.

### Not built yet

UPI payment, required add-ons (users are sent to the Swiggy app), adding addresses, order history, push notifications.

## Swiggy MCP Tools Used

| Tool | What SnapOrder uses it for |
| --- | --- |
| get_addresses | Saved delivery addresses |
| search_restaurants | Open restaurants and dishes for an address |
| get_restaurant_menu | Browsing a full menu |
| search_menu | Finding a dish and its options |
| get_food_cart | Reading the cart, and re-checking it before an order |
| update_food_cart | Changing the cart |
| flush_food_cart | Emptying the cart |
| fetch_food_coupons | Coupons for the cart (chat agent) |
| apply_food_coupon | Applying a coupon (chat agent) |
| get_payment_options | Checking pay on delivery is offered |
| place_food_order | Placing the confirmed order |
| get_food_orders | Finding an order whose reply was lost |
| track_food_order | Order status |
| report_error | Sending a user-reported problem to Swiggy |

## Tech Stack

| Layer | Technology | Purpose |
| --- | --- | --- |
| Frontend | Next.js 16 (App Router) | File-based routing, API routes, SSE streaming |
| Language | TypeScript (strict) | End-to-end type safety |
| Styling | Tailwind CSS v4 | Paper-and-ink "kitchen ticket" theme, mobile-first |
| AI: Vision | Gemini 2.5 Flash | Dish identification from user photo |
| AI: Agent | Gemini 2.5 Flash (tool-use) | Orchestrates MCP tool calls in agentic loop |
| MCP Client | @modelcontextprotocol/sdk | StreamableHTTPClientTransport to Swiggy |
| State | Zustand | Demo cart and active order in localStorage; the live cart stays with Swiggy |
| Polling | SWR | Background order tracking |
| Auth | OAuth 2.1 PKCE + iron-session | Swiggy login, with tokens in encrypted cookies |
| Hosting | Vercel | Serverless deployment, auto HTTPS, preview URLs |

## Setup

### Prerequisites

- Node.js 20.9+
- Gemini API key (free at aistudio.google.com)
- For live mode: a redirect URI whitelisted by Swiggy (apply at mcp.swiggy.com/builders)

### Quick Start

```bash
git clone https://github.com/jenak26/SnapOrder && cd SnapOrder
npm install
cp .env.example .env.local
```

Fill in `GEMINI_API_KEY` and `SESSION_SECRET` in `.env.local`, then:

```bash
npm run dev
```

This starts demo mode.

### Environment Variables

| Variable | Description | Required |
| --- | --- | --- |
| GEMINI_API_KEY | Google AI Studio key | Yes |
| SESSION_SECRET | Random string of 32+ characters | Yes |
| RESTAURANT_DATA_PROVIDER | `swiggy` turns on live mode | Live mode |
| SWIGGY_REDIRECT_URI | OAuth callback. Must match the URI Swiggy whitelisted exactly. Defaults to `<site>/api/auth/callback` | Live mode |
| SWIGGY_BASE_URL | Swiggy staging or the local stand-in, for testing | No |
| NEXT_PUBLIC_MOCK_MODE | `true` forces demo mode | No |

### Live Mode

Set `RESTAURANT_DATA_PROVIDER=swiggy` and rebuild: the home page is static, so the mode is fixed at build time. No Swiggy client ID or secret is needed, because the app registers itself with Swiggy at login. **Orders placed in live mode are real.**

To try live mode locally with a real Swiggy login, set `RESTAURANT_DATA_PROVIDER=swiggy` in `.env.local`, run `npm run dev`, and open `http://localhost:3000`. Use that exact host and port, because the callback must match a whitelisted URI. Confirming an order on the default server places a real order.

### Testing Without Swiggy

`npm run stub` starts a local stand-in for Swiggy on port 4010. Point the app at it with `SWIGGY_BASE_URL=http://localhost:4010`.

`npm run test:live` runs the live API flow end to end against its own stand-in. It needs a build first and places no real orders:

```bash
npm run build
npm run test:live
```

## Architecture Decisions

- Gemini 2.5 Flash was selected because it supports native multimodal vision and tool-use in one model. Its 1M token context can hold the full conversation and cart state, and the free tier is sufficient for demo scale.

- SSE was chosen over WebSockets because it works on Vercel serverless without additional infrastructure. It also keeps client-side consumption simple with `ReadableStream`, and per-request stateless execution fits the agentic loop pattern.

- MCP was chosen over direct REST because it aligns with Swiggy's agent-native design intent. Tool declarations are reusable across both the chat agent and direct API routes, and the architecture remains future-proof as Swiggy adds more MCP servers.

- Swiggy holds the only copy of the live cart. SnapOrder re-reads it after every change instead of keeping its own totals, so edits made in the Swiggy app are picked up.

## Compliance

- Data handling: user photos are processed server-side by Gemini and never stored. Live mode uses the chosen Swiggy address, never device location. Demo coordinates are sent to OpenStreetMap and Gemini and are not stored by SnapOrder.
- Attribution: Swiggy branding is visible in restaurant cards, cart, chat panel, and order tracker per Builders Club guidelines.
- Privacy: full data handling declaration at `/privacy`. Governed by Swiggy's platform terms for transaction data.

## Built By

Janak Kabra · 2nd year CS @ VIT Vellore 



---

Built for Swiggy Builders Club · April 2026
