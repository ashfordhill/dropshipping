import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Container from "@mui/material/Container";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useEffect, useState, type FormEvent } from "react";
import { Link as RouterLink, useParams, useSearchParams } from "react-router";
import { formatMoney } from "../../../shared/money.ts";
import { useBrand } from "../../brand/BrandContext";
import { ApiError, cartApi, navigation } from "../../cart/api";
import { useCartStore } from "../../cart/store";
import { useAsync } from "../../catalog/useAsync";
import { usePageTitle } from "../usePageTitle";
import { LoadError, Loading, NotFoundContent } from "./Simple";

// The stand-in for Stripe's hosted page when PAYMENTS_MODE=fake. The Worker 404s it in production (CP-04).

export function FakeCheckoutPage() {
  usePageTitle("Test checkout");
  const { id = "" } = useParams();
  const brand = useBrand();
  const state = useAsync(`fake:${brand.slug}:${id}`, (signal) => cartApi.fakeSession(brand.slug, id, signal));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (state.status === "loading") return <Loading label="Loading checkout" />;
  if (state.status === "notfound") return <NotFoundContent />;
  if (state.status === "error") return <LoadError />;
  const view = state.data;

  if (view.status !== "open") {
    return (
      <Container maxWidth="sm" sx={{ py: 5 }}>
        <Typography variant="h1" component="h1" sx={{ mb: 2 }}>
          {view.status === "expired" ? "This checkout has expired" : "This checkout is already paid"}
        </Typography>
        <Button component={RouterLink} to="/cart" variant="contained">
          Back to your cart
        </Button>
      </Container>
    );
  }

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? "");
    setBusy(true);
    setError(null);
    try {
      const { url } = await cartApi.fakeComplete(brand.slug, id, {
        email: field("email"),
        name: field("name"),
        line1: field("line1"),
        city: field("city"),
        state: field("state"),
        postalCode: field("postalCode"),
      });
      navigation.go(url);
    } catch (e) {
      setError(e instanceof ApiError && e.status === 410 ? "This checkout has expired. Return to your cart and start again." : "Please check your details and try again.");
      setBusy(false);
    }
  };

  return (
    <Container maxWidth="sm" sx={{ py: { xs: 2, md: 4 } }}>
      <Alert severity="info" sx={{ mb: 2 }}>
        Test checkout. No payment is taken and no card is needed.
      </Alert>
      <Typography variant="h1" component="h1" sx={{ mb: 2 }}>
        {view.brandName} checkout
      </Typography>
      <Box component="ul" aria-label="Order summary" sx={{ listStyle: "none", m: 0, mb: 2, p: 0 }}>
        {view.lines.map((line) => (
          <Box component="li" key={`${line.title}-${line.variantTitle}`} sx={{ display: "flex", justifyContent: "space-between", gap: 2, py: 0.5 }}>
            <span>
              {line.quantity} x {line.title}
              {line.variantTitle ? ` (${line.variantTitle})` : ""}
            </span>
            <span>{formatMoney(line.lineTotalCents, view.currency)}</span>
          </Box>
        ))}
        <Box component="li" sx={{ display: "flex", justifyContent: "space-between", py: 0.5 }}>
          <span>Shipping</span>
          <span>{view.shippingCents === 0 ? "Free" : formatMoney(view.shippingCents, view.currency)}</span>
        </Box>
        <Box component="li" sx={{ display: "flex", justifyContent: "space-between", py: 0.5, fontWeight: 700 }}>
          <span>Total</span>
          <span>{formatMoney(view.totalCents, view.currency)}</span>
        </Box>
      </Box>
      {error ? (
        <Alert severity="error" role="alert" sx={{ mb: 2 }}>
          {error}
        </Alert>
      ) : null}
      <Box component="form" onSubmit={onSubmit}>
        <Stack spacing={2}>
          <TextField name="email" type="email" label="Email" required autoComplete="email" />
          <TextField name="name" label="Full name" required autoComplete="name" />
          <TextField name="line1" label="Address" required autoComplete="address-line1" />
          <TextField name="city" label="City" required autoComplete="address-level2" />
          <TextField name="state" label="State" required autoComplete="address-level1" />
          <TextField name="postalCode" label="ZIP code" required autoComplete="postal-code" />
          <Typography color="text.secondary">Shipping to the United States only.</Typography>
          <Button type="submit" variant="contained" size="large" disabled={busy}>
            {busy ? "Paying..." : `Pay ${formatMoney(view.totalCents, view.currency)}`}
          </Button>
        </Stack>
      </Box>
    </Container>
  );
}

type OrderState = { status: "waiting" } | { status: "found"; number: string; maskedEmail: string } | { status: "slow" };

export function CheckoutSuccessPage() {
  usePageTitle("Thank you");
  const brand = useBrand();
  const [params] = useSearchParams();
  const sessionId = params.get("session_id") ?? "";
  const [order, setOrder] = useState<OrderState>({ status: "waiting" });

  // Stripe sends the shopper here only after payment, so the cart is done with.
  useEffect(() => {
    useCartStore.getState().clear(brand.slug);
  }, [brand.slug]);

  // The order is created by the webhook, which can arrive a moment after the redirect.
  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attempt = async (n: number) => {
      try {
        const found = await cartApi.orderBySession(brand.slug, sessionId);
        if (!cancelled) setOrder({ status: "found", ...found });
        return;
      } catch {
        // not there yet
      }
      if (cancelled) return;
      if (n >= 10) setOrder({ status: "slow" });
      else timer = setTimeout(() => void attempt(n + 1), 1500);
    };
    void attempt(1);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [brand.slug, sessionId]);

  return (
    <Container maxWidth="md" sx={{ py: 5 }}>
      <Typography variant="h1" component="h1" sx={{ mb: 2 }}>
        Thank you for your order
      </Typography>
      <Box role="status" sx={{ mb: 3 }}>
        {order.status === "found" ? (
          <>
            <Typography sx={{ fontSize: "1.25rem", fontWeight: 700 }}>Order number {order.number}</Typography>
            <Typography>A confirmation is on its way to {order.maskedEmail}. Keep your order number: you need it with your email to check on your order.</Typography>
          </>
        ) : order.status === "slow" ? (
          <Typography>Your payment went through. Your order number is still being created; you will get it by email shortly.</Typography>
        ) : (
          <Typography>Finishing your order...</Typography>
        )}
      </Box>
      <Stack direction="row" spacing={1.5} useFlexGap sx={{ flexWrap: "wrap" }}>
        <Button component={RouterLink} to={order.status === "found" ? `/orders/lookup?number=${encodeURIComponent(order.number)}` : "/orders/lookup"} variant="contained">
          Check order status
        </Button>
        <Button component={RouterLink} to="/" variant="outlined">
          Keep shopping
        </Button>
      </Stack>
    </Container>
  );
}
