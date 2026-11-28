import Container from "@mui/material/Container";
import Typography from "@mui/material/Typography";
import { useParams } from "react-router";
import { catalogApi } from "../../catalog/api";
import { ProductTiles } from "../../catalog/ProductTiles";
import { useAsync } from "../../catalog/useAsync";
import { useBrand } from "../../brand/BrandContext";
import { usePageTitle } from "../usePageTitle";
import { LoadError, Loading, NotFoundContent } from "./Simple";

export function CollectionPage() {
  const { slug = "" } = useParams();
  const brand = useBrand();
  const state = useAsync(`${brand.slug}:${slug}`, (signal) => catalogApi.collection(brand.slug, slug, signal));
  usePageTitle(state.status === "ok" ? state.data.title : state.status === "notfound" ? "Page not found" : "Collection");

  if (state.status === "loading") return <Loading label="Loading collection" />;
  if (state.status === "notfound") return <NotFoundContent />;
  if (state.status === "error") return <LoadError />;
  const collection = state.data;
  return (
    <Container maxWidth="lg" sx={{ py: { xs: 3, md: 5 } }}>
      <Typography variant="h1" component="h1" sx={{ mb: 1 }}>
        {collection.title}
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        {collection.description}
      </Typography>
      <ProductTiles products={collection.products} label={`${collection.title} products`} />
    </Container>
  );
}
