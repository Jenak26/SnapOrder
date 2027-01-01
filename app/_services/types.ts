export interface MenuItem {
  itemId: string;
  name: string;
  description: string;
  price: number;
  imageUrl?: string;
  isVeg: boolean;
  rating?: number;
  customizations?: string[];
}

export interface MenuSection {
  name: string;
  items: MenuItem[];
}

// ── Agent/Chat Types ─────────────────────────────────────
export interface AgentCartItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
  restaurant?: string;
}

export interface AgentCart {
  restaurantId: string;
  restaurantName: string;
  items: AgentCartItem[];
  subtotal: number;
  discount?: number;
  appliedCoupon?: string | null;
}

export interface ToolCallEvent {
  name: string;
  args?: unknown;
  status: "running" | "done" | "error";
  resultSummary?: string;
}

export interface ChatMessage {
  role: "user" | "agent";
  content: string;
  timestamp: Date;
  toolCalls?: ToolCallEvent[];
}
