import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Container from "@mui/material/Container";
import IconButton from "@mui/material/IconButton";
import Link from "@mui/material/Link";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useEffect, useState } from "react";
import { Link as RouterLink } from "react-router";
import type { CartQuote } from "../../../shared/checkout/types.ts";
import { MAX_LINE_QUANTITY } from "../../../shared/checkout/types.ts";
import { formatMoney } from "../../../shared/money.ts";
import { useBrand } from "../../brand/BrandContext";
import { ApiError, cartApi, navigation } from "../../cart/api";
import { useCartLines, useCartStore } from "../../cart/store";
import { usePageTitle } from "../usePageTitle";
import { LoadError, Loading } from "./Simple";

type QuoteState = { status: "loading" } | { status: "error" } | { status: "ok"; quote: CartQuote };

/** Prices the cart on the server. The previous quote stays on screen while a new one loads, so the controls keep focus. */
function useQuote(brand: string, lines: { variantId: string; quantity: number }[]): QuoteState {
  const [state, setState] = useState<QuoteState>({ status: "loading" });
  const key = lines.map((l) => `${l.variantId}:${l.quantity}`).join(",");
  useEffect(() => {
    if (lines.length === 0) return;
    const controller = new AbortController();
    cartApi.quote(brand, lines, controller.signal).then(
      (quote) => setState({ status: "ok", quote }),
      () => {
        if (!controller.signal.aborted) setState({ status: "error" });
      },
    );
    return () => controller.abort();
    // The key identifies the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brand, key]);
  return state;
}

function EmptyCart() {
  return (
    <Container maxWidth="md" sx={{ py: 5 }}>
      <Typography variant="h1" component="h1" sx={{ mb: 2 }}>
        Your cart
      </Typography>
      <Typography sx={{ mb: 3 }}>Your cart is empty.</Typography>
      <Button component={RouterLink} to="/" variant="contained">
        Keep shopping
      </Button>
    </Container>
  );
}

export function CartPage() {
  usePageTitle("Your cart");
  const brand = useBrand();
  const lines = useCartLines(brand.slug);
  const { setQuantity, remove, removeMany } = useCartStore.getState();
  const state = useQuote(brand.slug, lines);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const unavailable = state.status === "ok" ? state.quote.unavailable : [];
  useEffect(() => {
    if (unavailable.length > 0) {
      removeMany(brand.slug, unavailable);
      setNotice("Some items are no longer available and were removed from your cart.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unavailable.join(",")]);

  if (lines.length === 0 && !notice) return <EmptyCart />;
  if (lines.length === 0) {
    return (
      <>
        <Container maxWidth="md" sx={{ pt: 3 }}>
          <Alert severity="warning" role="status">
            {notice}
          </Alert>
        </Container>
        <EmptyCart />
      </>
    );
  }
  if (state.status === "loading") return <Loading label="Loading your cart" />;
  if (state.status === "error") return <LoadError />;
  const { quote } = state;

  const checkout = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const { url } = await cartApi.checkout(brand.slug, lines);
      navigation.go(url);
    } catch (error) {
      if (error instanceof ApiError && error.code === "items_unavailable") {
        const gone = Array.isArray(error.body.unavailable) ? (error.body.unavailable as string[]) : [];
        removeMany(brand.slug, gone);
        setNotice("Some items are no longer available and were removed from your cart. Please review it and try again.");
      } else {
        setNotice("We could not start checkout. Please try again in a moment.");
      }
      setBusy(false);
    }
  };

  return (
    <Container maxWidth="md" sx={{ py: { xs: 2, md: 4 } }}>
      <Typography variant="h1" component="h1" sx={{ mb: 2 }}>
        Your cart
      </Typography>
      {notice ? (
        <Alert severity="warning" role="status" sx={{ mb: 2 }}>
          {notice}
        </Alert>
      ) : null}
      <Box component="ul" aria-label="Cart items" sx={{ listStyle: "none", m: 0, p: 0 }}>
        {quote.lines.map((line) => (
          <Box
            component="li"
            key={line.variantId}
            sx={{ display: "grid", gridTemplateColumns: "72px 1fr", gap: 2, py: 2, borderBottom: 1, borderColor: "divider" }}
          >
            {line.image ? (
              <Box component="img" src={line.image.url} alt={line.image.alt} width={72} height={72} sx={{ width: 72, height: 72, objectFit: "cover", borderRadius: 1 }} />
            ) : (
              <Box sx={{ width: 72, height: 72, bgcolor: "background.paper", borderRadius: 1 }} />
            )}
            <Box>
              <Link component={RouterLink} to={`/products/${line.productSlug}`} color="inherit" underline="hover" sx={{ fontWeight: 600 }}>
                {line.title}
              </Link>
              {line.variantTitle ? <Typography color="text.secondary">{line.variantTitle}</Typography> : null}
              <Typography>
                {formatMoney(line.unitPriceCents, quote.currency)} each, {formatMoney(line.lineTotalCents, quote.currency)} total
              </Typography>
              <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: "center", mt: 1, flexWrap: "wrap" }}>
                <IconButton
                  aria-label={`Decrease quantity of ${line.title}`}
                  size="small"
                  disabled={line.quantity <= 1}
                  onClick={() => setQuantity(brand.slug, line.variantId, line.quantity - 1)}
                  sx={{ border: 1, borderColor: "divider", width: 36, height: 36 }}
                >
                  −
                </IconButton>
                <Typography component="span" aria-label={`Quantity of ${line.title}`} sx={{ minWidth: 24, textAlign: "center" }}>
                  {line.quantity}
                </Typography>
                <IconButton
                  aria-label={`Increase quantity of ${line.title}`}
                  size="small"
                  disabled={line.quantity >= MAX_LINE_QUANTITY}
                  onClick={() => setQuantity(brand.slug, line.variantId, line.quantity + 1)}
                  sx={{ border: 1, borderColor: "divider", width: 36, height: 36 }}
                >
                  +
                </IconButton>
                <Button size="small" onClick={() => remove(brand.slug, line.variantId)} aria-label={`Remove ${line.title}`}>
                  Remove
                </Button>
              </Stack>
            </Box>
          </Box>
        ))}
      </Box>

      <Box sx={{ mt: 3, ml: "auto", maxWidth: 360 }}>
        <Stack spacing={0.5} component="dl" sx={{ m: 0 }}>
          <Row label="Items" value={formatMoney(quote.subtotalCents, quote.currency)} />
          <Row label={quote.shipping.label} value={quote.shipping.amountCents === 0 ? "Free" : formatMoney(quote.shipping.amountCents, quote.currency)} />
          <Row label="Total" value={formatMoney(quote.totalCents, quote.currency)} strong />
        </Stack>
        <Typography color="text.secondary" sx={{ mt: 1, fontSize: "0.875rem" }}>
          Promotion codes are entered on the secure payment page. Duties are included in the price.
        </Typography>
        <Button variant="contained" size="large" fullWidth disabled={busy} onClick={checkout} sx={{ mt: 2 }}>
          {busy ? "Opening checkout..." : "Checkout"}
        </Button>
        <Button component={RouterLink} to="/" fullWidth sx={{ mt: 1 }}>
          Keep shopping
        </Button>
      </Box>
    </Container>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <Box sx={{ display: "flex", justifyContent: "space-between", gap: 2, fontWeight: strong ? 700 : 400 }}>
      <dt>{label}</dt>
      <dd style={{ margin: 0 }}>{value}</dd>
    </Box>
  );
}
