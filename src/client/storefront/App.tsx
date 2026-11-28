import CssBaseline from "@mui/material/CssBaseline";
import { ThemeProvider } from "@mui/material/styles";
import { useMemo } from "react";
import { Route, Routes } from "react-router";
import type { BrandConfig } from "../../shared/brand/schema.ts";
import { BrandProvider } from "../brand/BrandContext";
import { createBrandTheme } from "../brand/theme";
import { ConsentBanner, ConsentProvider } from "../consent/consent";
import { Layout } from "./Layout";
import { HomePage } from "./pages/Home";
import { PolicyPage } from "./pages/Policy";
import { CollectionPage } from "./pages/Collection";
import { ProductPage } from "./pages/Product";
import { SearchPage } from "./pages/Search";
import { NotFoundPage } from "./pages/Simple";
import { CartPage } from "./pages/Cart";
import { CheckoutSuccessPage, FakeCheckoutPage } from "./pages/Checkout";
import { OrderActionPage } from "./pages/OrderAction";
import { OrderLookupPage } from "./pages/OrderLookup";
import { OutboxPage } from "./pages/Outbox";

export function App({ brand }: { brand: BrandConfig }) {
  const theme = useMemo(() => createBrandTheme(brand), [brand]);
  return (
    <BrandProvider brand={brand}>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <ConsentProvider brandSlug={brand.slug}>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<HomePage />} />
            <Route path="policies/:slug" element={<PolicyPage />} />
            <Route path="collections/:slug" element={<CollectionPage />} />
            <Route path="products/:slug" element={<ProductPage />} />
            <Route path="search" element={<SearchPage />} />
            <Route path="cart" element={<CartPage />} />
            <Route path="checkout/success" element={<CheckoutSuccessPage />} />
            <Route path="checkout/fake/:id" element={<FakeCheckoutPage />} />
            <Route path="orders/lookup" element={<OrderLookupPage />} />
            <Route path="orders/cancel" element={<OrderActionPage kind="cancel" />} />
            <Route path="orders/keep" element={<OrderActionPage kind="keep" />} />
            <Route path="dev/outbox" element={<OutboxPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
        <ConsentBanner />
        </ConsentProvider>
      </ThemeProvider>
    </BrandProvider>
  );
}
