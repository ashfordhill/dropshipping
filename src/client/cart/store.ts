import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import { MAX_CART_LINES, MAX_LINE_QUANTITY, type CartLine } from "../../shared/checkout/types.ts";

// The cart holds only variant ids and quantities. Names and prices come from the server every time the
// cart is shown (CT-02). Carts are kept separately per brand, so two brands on one device never mix.

// Some in-app browsers block localStorage; fall back to memory rather than break the page.
const memory = new Map<string, string>();
const storage: StateStorage = {
  getItem: (name) => {
    try {
      return window.localStorage.getItem(name);
    } catch {
      return memory.get(name) ?? null;
    }
  },
  setItem: (name, value) => {
    try {
      window.localStorage.setItem(name, value);
    } catch {
      memory.set(name, value);
    }
  },
  removeItem: (name) => {
    try {
      window.localStorage.removeItem(name);
    } catch {
      memory.delete(name);
    }
  },
};

const clamp = (quantity: number) => Math.max(1, Math.min(MAX_LINE_QUANTITY, Math.floor(quantity)));

interface CartState {
  carts: Record<string, CartLine[]>;
  add: (brand: string, variantId: string, quantity?: number) => void;
  setQuantity: (brand: string, variantId: string, quantity: number) => void;
  remove: (brand: string, variantId: string) => void;
  removeMany: (brand: string, variantIds: string[]) => void;
  clear: (brand: string) => void;
}

function withLines(state: CartState, brand: string, lines: CartLine[]): Pick<CartState, "carts"> {
  const carts = { ...state.carts };
  if (lines.length === 0) delete carts[brand];
  else carts[brand] = lines;
  return { carts };
}

export const useCartStore = create<CartState>()(
  persist(
    (set) => ({
      carts: {},
      add: (brand, variantId, quantity = 1) =>
        set((state) => {
          const lines = state.carts[brand] ?? [];
          const existing = lines.find((l) => l.variantId === variantId);
          if (existing) return withLines(state, brand, lines.map((l) => (l === existing ? { ...l, quantity: clamp(l.quantity + quantity) } : l)));
          if (lines.length >= MAX_CART_LINES) return state;
          return withLines(state, brand, [...lines, { variantId, quantity: clamp(quantity) }]);
        }),
      setQuantity: (brand, variantId, quantity) =>
        set((state) => withLines(state, brand, (state.carts[brand] ?? []).map((l) => (l.variantId === variantId ? { ...l, quantity: clamp(quantity) } : l)))),
      remove: (brand, variantId) => set((state) => withLines(state, brand, (state.carts[brand] ?? []).filter((l) => l.variantId !== variantId))),
      removeMany: (brand, variantIds) =>
        set((state) => withLines(state, brand, (state.carts[brand] ?? []).filter((l) => !variantIds.includes(l.variantId)))),
      clear: (brand) => set((state) => withLines(state, brand, [])),
    }),
    { name: "storefront-cart-v1", storage: createJSONStorage(() => storage), partialize: (state) => ({ carts: state.carts }) },
  ),
);

const EMPTY: CartLine[] = [];

/** The active brand's cart lines. */
export function useCartLines(brand: string): CartLine[] {
  return useCartStore((state) => state.carts[brand] ?? EMPTY);
}

export function cartCount(lines: CartLine[]): number {
  return lines.reduce((sum, l) => sum + l.quantity, 0);
}
