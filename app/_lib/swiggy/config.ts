/** Live mode talks to Swiggy. Anything else is the self-contained demo. */
export const isLiveMode = () =>
  process.env.RESTAURANT_DATA_PROVIDER === "swiggy" &&
  process.env.NEXT_PUBLIC_MOCK_MODE !== "true";

/** Override with https://mcp-staging.swiggy.com, or the local stub, for testing. */
export const swiggyBaseUrl = () =>
  (process.env.SWIGGY_BASE_URL || "https://mcp.swiggy.com").replace(/\/$/, "");

/** Swiggy caps Builders Club orders at ₹1000. */
export const ORDER_CAP = 1000;
