/** Shapes shared by the live routes and the live UI. Safe to import client-side. */

export interface LiveAddress {
  id: string;
  label: string;
  line: string;
}

export interface LiveRestaurant {
  id: string;
  name: string;
  cuisine?: string;
  area?: string;
  rating?: number;
  ratings?: string;
  distanceKm?: number;
  eta?: string;
  costForTwo?: string;
  offer?: string;
  image?: string;
}

export interface LiveDish {
  id: string;
  name: string;
  price?: number;
  isVeg?: boolean;
  image?: string;
  restaurantId: string;
  restaurantName: string;
  rating?: number;
  etaMinutes?: number;
}

export interface LiveSearch {
  restaurants: LiveRestaurant[];
  dishes: LiveDish[];
}

export interface VariantChoice {
  groupId: string;
  variationId: string;
}

export interface LiveVariantGroup {
  groupId: string;
  name: string;
  options: {
    id: string;
    name: string;
    price?: number;
    isDefault: boolean;
    inStock: boolean;
    dependsOn?: VariantChoice;
  }[];
}

export type VariantFormat = "variants" | "variantsV2";

export interface LiveMenuItem {
  id: string;
  name: string;
  description?: string;
  price?: number;
  isVeg?: boolean;
  rating?: string;
  image?: string;
  bestseller: boolean;
  inStock: boolean;
  /** Set on browse results, whose options have to be looked up first. */
  needsDetails: boolean;
  /** Swiggy requires an add-on choice that SnapOrder can't make yet. */
  requiresAddon: boolean;
  priceModel?: "additive" | "combination";
  variantFormat?: VariantFormat;
  variantGroups: LiveVariantGroup[];
}

export interface LiveMenuSection {
  name: string;
  items: LiveMenuItem[];
}

export interface LiveCartItem {
  id: string;
  name: string;
  quantity: number;
  total: number;
  inStock: boolean;
  variants: VariantChoice[];
  options: string[];
  hasAddons: boolean;
}

export interface LiveCart {
  /** Changes whenever anything the user would be agreeing to changes. */
  version: string;
  restaurantId?: string;
  restaurantName?: string;
  items: LiveCartItem[];
  itemCount: number;
  itemTotal: number;
  delivery: number;
  taxes: number;
  discount: number;
  coupon?: string;
  toPay: number;
}

export type CheckoutResult =
  | {
      status: "placed";
      orderId: string | null;
      restaurantName: string | null;
      eta: string | null;
      total: number | string | null;
    }
  | { status: "uncertain"; message: string }
  | { status: "changed"; message: string; cart: LiveCart }
  | { status: "blocked"; message: string };

export interface LiveTracking {
  found: boolean;
  title?: string;
  subtitle?: string;
  eta?: string;
  status?: string;
  progress?: number;
}
