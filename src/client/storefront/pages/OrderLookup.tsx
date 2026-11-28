import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Container from "@mui/material/Container";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useState, type FormEvent } from "react";
import { useSearchParams } from "react-router";
import type { OrderLookupResult } from "../../../shared/checkout/types.ts";
import { isOrderStatus, ORDER_STATUS_LABELS } from "../../../shared/orders/state-machine.ts";
import { formatMoney } from "../../../shared/money.ts";
import { useBrand } from "../../brand/BrandContext";
import { ApiError, cartApi } from "../../cart/api";
import { IssueReport } from "../../support/IssueReport";
import { usePageTitle } from "../usePageTitle";

// OF-07: order status by order number and email. No accounts (NG-02).

export function OrderLookupPage() {
  usePageTitle("Order status");
  const brand = useBrand();
  const [params] = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<OrderLookupResult | null>(null);
  // The email that found the order, kept so a problem report is proved the same way.
  const [foundWith, setFoundWith] = useState("");

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const email = String(form.get("email") ?? "");
      setResult(await cartApi.lookup(brand.slug, String(form.get("orderNumber") ?? ""), email));
      setFoundWith(email);
    } catch (e) {
      if (e instanceof ApiError && e.status === 429) setError("Too many attempts. Please wait a minute and try again.");
      else if (e instanceof ApiError && e.status === 404) setError("We could not find an order with that number and email. Check both and try again.");
      else setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Container maxWidth="sm" sx={{ py: { xs: 2, md: 4 } }}>
      <Typography variant="h1" component="h1" sx={{ mb: 1 }}>
        Order status
      </Typography>
      <Typography sx={{ mb: 3 }}>Enter your order number and the email you used at checkout.</Typography>
      {error ? (
        <Alert severity="error" role="alert" sx={{ mb: 2 }}>
          {error}
        </Alert>
      ) : null}
      <Box component="form" onSubmit={onSubmit} sx={{ mb: 4 }}>
        <Stack spacing={2}>
          <TextField name="orderNumber" label="Order number" required defaultValue={params.get("number") ?? ""} autoComplete="off" />
          <TextField name="email" type="email" label="Email" required autoComplete="email" />
          <Button type="submit" variant="contained" size="large" disabled={busy}>
            {busy ? "Looking up..." : "Look up order"}
          </Button>
        </Stack>
      </Box>

      {result ? (
        <Box component="section" aria-labelledby="order-heading">
          <Typography variant="h2" component="h2" id="order-heading" sx={{ fontSize: "1.25rem", mb: 1 }}>
            Order {result.number}
          </Typography>
          <Typography sx={{ fontWeight: 700 }}>Status: {isOrderStatus(result.status) ? ORDER_STATUS_LABELS[result.status] : result.status}</Typography>
          <Typography color="text.secondary" sx={{ mb: 2 }}>
            Placed {new Date(result.placedAt).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}
          </Typography>
          <Box component="ul" aria-label="Items" sx={{ listStyle: "none", m: 0, mb: 2, p: 0 }}>
            {result.items.map((item) => (
              <Box component="li" key={`${item.title}-${item.variantTitle}`} sx={{ display: "flex", justifyContent: "space-between", gap: 2, py: 0.5 }}>
                <span>
                  {item.quantity} x {item.title}
                  {item.variantTitle ? ` (${item.variantTitle})` : ""}
                </span>
                <span>{formatMoney(item.unitPriceCents * item.quantity, result.currency)}</span>
              </Box>
            ))}
          </Box>
          <Typography sx={{ fontWeight: 700 }}>Total {formatMoney(result.totalCents, result.currency)}</Typography>
          {result.status === "late" && result.expectedShipBy ? (
            <Alert severity="warning" sx={{ mt: 2 }}>
              Your order is delayed. We now expect to ship it by {new Date(result.expectedShipBy).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" })}. We emailed you a link to cancel for a full refund if you would rather not wait.
            </Alert>
          ) : null}
          {result.tracking.length > 0 ? (
            <Box component="ul" aria-label="Tracking" sx={{ listStyle: "none", m: 0, mt: 2, p: 0 }}>
              {result.tracking.map((t) => (
                <Box component="li" key={`${t.carrier}-${t.number}`} sx={{ py: 0.5 }}>
                  <strong>
                    {t.carrier}: {t.number}
                  </strong>
                  {t.note ? <span> ({t.note})</span> : null}
                </Box>
              ))}
            </Box>
          ) : (
            <Typography sx={{ mt: 2 }}>Tracking will appear here once your order ships.</Typography>
          )}
          <Typography variant="h3" component="h3" sx={{ fontSize: "1.05rem", mt: 3, mb: 1 }}>
            History
          </Typography>
          <Box component="ol" aria-label="Order history" sx={{ m: 0, pl: 2.5 }}>
            {result.timeline.map((entry) => (
              <Box component="li" key={`${entry.at}-${entry.text}`} sx={{ py: 0.25 }}>
                {new Date(entry.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}: {entry.text}
              </Box>
            ))}
          </Box>
          {result.status === "shipped" || result.status === "delivered" ? <IssueReport key={result.number} orderNumber={result.number} email={foundWith} /> : null}
        </Box>
      ) : null}
    </Container>
  );
}
