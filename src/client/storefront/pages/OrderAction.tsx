import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Container from "@mui/material/Container";
import Typography from "@mui/material/Typography";
import { useState } from "react";
import { Link as RouterLink, useSearchParams } from "react-router";
import { useBrand } from "../../brand/BrandContext";
import { ApiError, cartApi } from "../../cart/api";
import { usePageTitle } from "../usePageTitle";

// OF-06: the page behind the links in a delay notice. One button does it. The page never acts on load, so
// a mail scanner that opens the link cannot cancel an order.

type Phase = "ask" | "busy" | "done" | "already" | "unavailable" | "error";

const COPY = {
  cancel: {
    title: "Cancel your order",
    ask: (n: string) => `Cancel order ${n} and get a full refund? We will refund the whole amount to your original payment method, at no cost to you.`,
    button: "Cancel and refund my order",
    done: "Your order is cancelled and refunded. We have emailed you a confirmation. Your bank may take 5 to 10 business days to show the refund.",
    already: "This order is already cancelled and refunded.",
  },
  keep: {
    title: "Keep your order",
    ask: (n: string) => `Do you still want order ${n}? Tell us you are happy to wait and we will keep it open and ship it as soon as we can.`,
    button: "Yes, keep my order",
    done: "Thank you. We will keep your order open and email you when it ships.",
    already: "We already have your answer. Your order stays open.",
  },
} as const;

export function OrderActionPage({ kind }: { kind: "cancel" | "keep" }) {
  const copy = COPY[kind];
  usePageTitle(copy.title);
  const brand = useBrand();
  const [params] = useSearchParams();
  const order = params.get("order") ?? "";
  const token = params.get("token") ?? "";
  const [phase, setPhase] = useState<Phase>("ask");

  const submit = async () => {
    setPhase("busy");
    try {
      const { result } = await cartApi.orderAction(brand.slug, kind, order, token);
      setPhase(result === "already" ? "already" : "done");
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 409)) setPhase("unavailable");
      else setPhase("error");
    }
  };

  return (
    <Container maxWidth="sm" sx={{ py: { xs: 2, md: 4 } }}>
      <Typography variant="h1" component="h1" sx={{ mb: 2 }}>
        {copy.title}
      </Typography>
      {order && token ? null : <Alert severity="error">This link is incomplete. Please use the link in your email.</Alert>}
      {order && token && (phase === "ask" || phase === "busy") ? (
        <>
          <Typography sx={{ mb: 3 }}>{copy.ask(order)}</Typography>
          <Button variant="contained" size="large" onClick={submit} disabled={phase === "busy"}>
            {phase === "busy" ? "Working..." : copy.button}
          </Button>
        </>
      ) : null}
      {phase === "done" ? <Alert severity="success">{copy.done}</Alert> : null}
      {phase === "already" ? <Alert severity="info">{copy.already}</Alert> : null}
      {phase === "unavailable" ? (
        <Alert severity="warning" role="alert">
          This link no longer works. The order may have shipped, or it may already be closed. You can check it on the order status page.
        </Alert>
      ) : null}
      {phase === "error" ? (
        <Alert severity="error" role="alert">
          Something went wrong. Please try again in a moment.
        </Alert>
      ) : null}
      <Button component={RouterLink} to={`/orders/lookup${order ? `?number=${encodeURIComponent(order)}` : ""}`} sx={{ mt: 3 }}>
        Check order status
      </Button>
    </Container>
  );
}
