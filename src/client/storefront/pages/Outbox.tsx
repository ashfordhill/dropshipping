import Box from "@mui/material/Box";
import Container from "@mui/material/Container";
import Typography from "@mui/material/Typography";
import { cartApi } from "../../cart/api";
import { useAsync } from "../../catalog/useAsync";
import { usePageTitle } from "../usePageTitle";
import { LoadError, Loading, NotFoundContent } from "./Simple";

// Development and test only: the emails the store "sent". The Worker 404s the data in production.
export function OutboxPage() {
  usePageTitle("Email outbox");
  const state = useAsync("outbox", (signal) => cartApi.outbox(signal));
  if (state.status === "loading") return <Loading label="Loading emails" />;
  if (state.status === "notfound" || state.status === "error") return state.status === "error" ? <LoadError /> : <NotFoundContent />;
  return (
    <Container maxWidth="md" sx={{ py: 4 }}>
      <Typography variant="h1" component="h1" sx={{ mb: 2 }}>
        Email outbox
      </Typography>
      {state.data.messages.length === 0 ? <Typography>No emails yet.</Typography> : null}
      {state.data.messages.map((m) => (
        <Box component="article" key={m.id} sx={{ mb: 3, p: 2, bgcolor: "background.paper", borderRadius: 1 }}>
          <Typography variant="h2" component="h2" sx={{ fontSize: "1.1rem" }}>
            {m.subject}
          </Typography>
          <Typography color="text.secondary" sx={{ fontSize: "0.875rem" }}>
            To {m.to} from {m.from} ({m.brand}) at {m.createdAt}
          </Typography>
          <Box component="pre" sx={{ whiteSpace: "pre-wrap", fontFamily: "inherit", mt: 1 }}>
            {m.text}
          </Box>
        </Box>
      ))}
    </Container>
  );
}
