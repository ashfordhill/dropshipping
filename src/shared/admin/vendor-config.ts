import { z } from "zod";

// What an offer's adapter settings must hold for each API vendor (OF-03). The Worker's adapters and the
// admin's offer form check the same shapes.

/** CJdropshipping: the shipping method. The offer's own item code is CJ's variant id (`vid`). */
export const cjConfigSchema = z.object({
  logisticName: z.string().trim().min(1).max(50),
  fromCountryCode: z.string().trim().length(2).default("CN"),
});

/** BuckyDrop: the rest of the product. The offer's own item code is BuckyDrop's `skuCode`. The price is yuan, two decimals. */
export const buckyDropConfigSchema = z.object({
  spuCode: z.string().trim().min(1).max(40),
  platform: z.string().trim().min(1).max(200),
  productPriceCny: z.number().min(0).max(999_999_999).multipleOf(0.01),
  productImage: z.string().max(300).optional(),
  // BuckyDrop requires a contact phone on every order and checkout does not collect one, so the order carries this
  // one (the store's own contact number, set on the offer), or a placeholder when it is not given.
  contactPhone: z.string().trim().max(50).optional(),
});
