import Container from "@mui/material/Container";
import Typography from "@mui/material/Typography";
import { useSearchParams } from "react-router";
import { catalogApi } from "../../catalog/api";
import { ProductTiles } from "../../catalog/ProductTiles";
import { useAsync } from "../../catalog/useAsync";
import { useBrand } from "../../brand/BrandContext";
import { usePageTitle } from "../usePageTitle";
import { LoadError } from "./Simple";

export function SearchPage() {
  const [params] = useSearchParams();
  const q = (params.get("q") ?? "").trim().slice(0, 80);
  const brand = useBrand();
  const state = useAsync(q ? `${brand.slug}:${q}` : null, (signal) => catalogApi.search(brand.slug, q, signal));
  usePageTitle(q ? `Search: ${q}` : "Search");

  let body;
  if (!q) {
    body = <Typography>Type a word in the search box to find products.</Typography>;
  } else if (state.status === "error") {
    body = <LoadError />;
  } else if (state.status === "loading" || state.status === "notfound") {
    body = (
      <Typography role="status" color="text.secondary">
        Searching…
      </Typography>
    );
  } else if (state.data.length === 0) {
    body = <Typography role="status">{`No products match "${q}". Try a shorter word, or browse the collections on the home page.`}</Typography>;
  } else {
    body = (
      <>
        <Typography role="status" color="text.secondary" sx={{ mb: 2 }}>
          {state.data.length === 1 ? "1 product found" : `${state.data.length} products found`}
        </Typography>
        <ProductTiles products={state.data} label="Search results" />
      </>
    );
  }

  return (
    <Container maxWidth="lg" sx={{ py: { xs: 3, md: 5 } }}>
      <Typography variant="h1" component="h1" sx={{ mb: 2 }}>
        {q ? `Search results for “${q}”` : "Search"}
      </Typography>
      {body}
    </Container>
  );
}
