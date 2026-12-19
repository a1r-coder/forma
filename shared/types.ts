export type Product = "tee" | "hoodie";
export type Size = "S" | "M" | "L" | "XL" | "XXL";
export const SIZES: Size[] = ["S", "M", "L", "XL", "XXL"];

export type OrderStatus = "awaiting_payment" | "paid" | "sent" | "printing" | "delivering" | "delivered" | "cancelled";
export const STATUS_STEPS: { key: OrderStatus; label: string }[] = [
  { key: "paid", label: "Paid" },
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
}

export type Placement = "chest" | "sleeves" | "hem";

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
