import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Container from "@mui/material/Container";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { Link as RouterLink } from "react-router";
import { usePageTitle } from "../usePageTitle";

// Small pages and states shared by the storefront pages.

/** The 404 body, also used when a product or collection is not found. */
export function NotFoundContent() {
  return (
    <Container maxWidth="md" sx={{ py: 5 }}>
      <Typography variant="h1" component="h1" sx={{ mb: 2 }}>
        Page not found
      </Typography>
      <Typography sx={{ mb: 3 }}>We could not find that page. It may have moved, or the product may no longer be sold.</Typography>
      <Stack direction="row" spacing={1.5} useFlexGap sx={{ flexWrap: "wrap" }}>
        <Button component={RouterLink} to="/" variant="contained">
          Back to the home page
        </Button>
        <Button component={RouterLink} to="/search" variant="outlined">
          Search the shop
        </Button>
      </Stack>
    </Container>
  );
}

export function NotFoundPage() {
  usePageTitle("Page not found");
  return <NotFoundContent />;
}

export function Loading({ label }: { label: string }) {
  return (
    <Container maxWidth="lg" sx={{ py: 6, display: "flex", justifyContent: "center" }}>
      <CircularProgress aria-label={label} />
    </Container>
  );
}

export function LoadError() {
  return (
    <Container maxWidth="md" sx={{ py: 4 }}>
      <Alert severity="error">Something went wrong loading this page. Please refresh and try again.</Alert>
    </Container>
  );
}
