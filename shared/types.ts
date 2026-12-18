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
