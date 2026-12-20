export type Product = "tee" | "hoodie";
export type Size = "S" | "M" | "L" | "XL" | "XXL";
export const SIZES: Size[] = ["S", "M", "L", "XL", "XXL"];

// "requested": the person sent an order request (no payment yet); the team calls
// them to confirm, then the order moves to the print shop ("sent").
export type OrderStatus = "requested" | "awaiting_payment" | "paid" | "sent" | "printing" | "delivering" | "delivered" | "cancelled";
export const STATUS_STEPS: { key: OrderStatus; label: string }[] = [
  { key: "requested", label: "Request sent" },
  { key: "sent", label: "Sent to the print shop" },
  { key: "printing", label: "Printing" },
  { key: "delivering", label: "Out for delivery" },
  { key: "delivered", label: "Delivered" },
];

export interface Variant {
  key: "A" | "B" | "C";
  name: string;
  description: string;
  garmentColor: string; // hex
  inkColors: string[]; // hex
  svg: string; // sanitized artwork, viewBox 0 0 600 600
  image?: string; // painted artwork (/art/<file>), when the person asked for a painting or photo; svg is then a simple fallback
  placement?: Placement; // where the artwork is printed; chest when missing
  cutout?: boolean; // painted art with its background cut out: printed and shown as it is
  own?: boolean; // the person's own uploaded picture: printed as it is, never shown in the public feed
}

export type Placement = "chest" | "sleeves" | "hem";

// A print the person placed themselves: which spot, and where on the 1024 x 1024
// garment photo (centre and width in px, about 10 px per cm; prints are square).
export type Side = "front" | "back";
export type SpotId = "chest" | "pocket" | "back" | "neck" | "sleeveL" | "sleeveR";
export interface PrintSpot {
  spot: SpotId;
  x: number;
  y: number;
  w: number;
}

export interface Design {
  id: string;
  userId: number;
  author: string;
  prompt: string;
  product: Product;
  brief: { palette: string; motif: string; print: string };
  variants: Variant[];
  chosen?: Variant["key"];
  createdAt: number;
  published?: boolean; // the owner put it on the public feed (false: they took it off)
  publishedAt?: number;
}

export interface Order {
  id: string; // short code like F-0042
  userId: number;
  designId: string;
  variant: Variant["key"];
  product: Product;
  size: Size;
  qty: number;
  amount: number; // so'm
  status: OrderStatus;
  address?: string;
  phone?: string;
  prints?: PrintSpot[]; // where the design goes; missing on older orders (chest, or the design's own placement)
  location?: { lat: number; lng: number }; // the pin they dropped on the map
  addressNote?: string; // flat, entrance, floor, landmark
  deliveryDate?: string; // YYYY-MM-DD, Tashkent time
  deliveryWindow?: string; // "10:00-13:00"
  history: { status: OrderStatus; at: number }[];
  createdAt: number;
}

// How many more times someone can design. "plan" is Forma Plus, when it is on.
export interface Allowance {
  left: number; // everything they can still use
  free: number; // free tries plus order bonuses left
  plan: { until: number; left: number } | null;
}
export interface PlanInfo {
  /** false until a real payment provider is connected: the button then says "soon" */
  open?: boolean;
  price: number;
  designs: number;
  days: number;
  free: number;
  orderBonus: number;
}
export interface PlanPurchase {
  id: string; // P-xxxxxx
  userId: number;
  amount: number; // so'm
  status: "awaiting_payment" | "paid";
  createdAt: number;
  paidAt?: number;
}

// The design chat, kept on the server so it survives a reset or a new phone.
export type ChatItem = { role: "user"; text: string; at: number } | { role: "ai"; designId: string; at: number };
export interface Chat {
  id: string;
  title: string; // the first message
  items: ChatItem[];
  updatedAt: number;
}
