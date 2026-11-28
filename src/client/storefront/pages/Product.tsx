import Box from "@mui/material/Box";
import Breadcrumbs from "@mui/material/Breadcrumbs";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Container from "@mui/material/Container";
import FormControl from "@mui/material/FormControl";
import FormControlLabel from "@mui/material/FormControlLabel";
import FormLabel from "@mui/material/FormLabel";
import Link from "@mui/material/Link";
import Radio from "@mui/material/Radio";
import RadioGroup from "@mui/material/RadioGroup";
import Typography from "@mui/material/Typography";
import Alert from "@mui/material/Alert";
import { useState } from "react";
import { Link as RouterLink, useParams } from "react-router";
import { formatDeliveryRange } from "../../../shared/catalog/delivery.ts";
import type { ProductDetail } from "../../../shared/catalog/types.ts";
import { formatMoney } from "../../../shared/money.ts";
import { useBrand } from "../../brand/BrandContext";
import { catalogApi } from "../../catalog/api";
import { useCartStore } from "../../cart/store";
import { useAsync } from "../../catalog/useAsync";
import { usePageTitle } from "../usePageTitle";
import { LoadError, Loading, NotFoundContent } from "./Simple";

function Gallery({ product }: { product: ProductDetail }) {
  const [index, setIndex] = useState(0);
  const current = product.images[index] ?? product.images[0];
  if (!current) return null;
  return (
    <Box>
      <Box
        component="img"
        src={current.url}
        alt={current.alt}
        width={640}
        height={640}
        sx={{ display: "block", width: "100%", height: "auto", aspectRatio: "1 / 1", objectFit: "cover", borderRadius: 1, bgcolor: "background.paper" }}
      />
      {product.images.length > 1 ? (
        <Box component="ul" aria-label="Product images" sx={{ listStyle: "none", m: 0, mt: 1.5, p: 0, display: "flex", gap: 1 }}>
          {product.images.map((image, i) => (
            <Box component="li" key={image.url}>
              <Box
                component="button"
                type="button"
                aria-label={`Show image ${i + 1} of ${product.images.length}`}
                aria-pressed={i === index}
                onClick={() => setIndex(i)}
                sx={{
                  p: 0,
                  width: 64,
                  height: 64,
                  cursor: "pointer",
                  bgcolor: "transparent",
                  borderRadius: 1,
                  border: 2,
                  borderColor: i === index ? "primary.main" : "divider",
                  overflow: "hidden",
                  "&:focus-visible": { outline: "3px solid", outlineColor: "primary.main", outlineOffset: 2 },
                }}
              >
                <Box component="img" src={image.url} alt="" width={64} height={64} sx={{ display: "block", width: "100%", height: "100%", objectFit: "cover" }} />
              </Box>
            </Box>
          ))}
        </Box>
      ) : null}
    </Box>
  );
}

function ProductView({ product }: { product: ProductDetail }) {
  const [variantId, setVariantId] = useState(product.variants[0]?.id ?? "");
  const variant = product.variants.find((v) => v.id === variantId) ?? product.variants[0];
  const firstCollection = product.collections[0];
  const brand = useBrand();
  const [added, setAdded] = useState(false);
  return (
    <Container maxWidth="lg" sx={{ py: { xs: 2, md: 4 } }}>
      <Breadcrumbs aria-label="Breadcrumb" sx={{ mb: 2 }}>
        <Link component={RouterLink} to="/" underline="hover" color="inherit">
          Home
        </Link>
        {firstCollection ? (
          <Link component={RouterLink} to={`/collections/${firstCollection.slug}`} underline="hover" color="inherit">
            {firstCollection.title}
          </Link>
        ) : null}
        <Typography component="span" color="text.primary">
          {product.title}
        </Typography>
      </Breadcrumbs>

      <Box sx={{ display: "grid", gap: { xs: 3, md: 6 }, gridTemplateColumns: { xs: "1fr", md: "minmax(0, 1fr) minmax(0, 1fr)" } }}>
        <Gallery product={product} />
        <Box>
          <Typography variant="h1" component="h1" sx={{ mb: 1 }}>
            {product.title}
          </Typography>
          {variant ? (
            <Typography sx={{ fontSize: "1.5rem", fontWeight: 700, mb: 2 }} aria-live="polite">
              {formatMoney(variant.priceCents, variant.currency)}
            </Typography>
          ) : null}

          {product.variants.length > 1 ? (
            <FormControl sx={{ mb: 2.5 }}>
              <FormLabel id="variant-label">{product.variantLabel}</FormLabel>
              <RadioGroup row aria-labelledby="variant-label" value={variant?.id ?? ""} onChange={(event) => setVariantId(event.target.value)}>
                {product.variants.map((v) => (
                  <FormControlLabel key={v.id} value={v.id} control={<Radio />} label={v.title} />
                ))}
              </RadioGroup>
            </FormControl>
          ) : null}

          <Box sx={{ bgcolor: "background.paper", borderRadius: 1, p: 2, mb: 2.5 }}>
            <Typography variant="h2" component="h2" sx={{ fontSize: "1rem", mb: 0.5 }}>
              Delivery window
            </Typography>
            <Typography>
              Estimated delivery {formatDeliveryRange(product.delivery)}
            </Typography>
            <Typography color="text.secondary" sx={{ fontSize: "0.875rem" }}>
              {product.delivery.profileName}, usually {product.delivery.minDays} to {product.delivery.maxDays} days from your order.
            </Typography>
          </Box>

          {product.badges.length > 0 ? (
            <Box component="ul" aria-label="Product facts" sx={{ listStyle: "none", m: 0, mb: 2.5, p: 0, display: "flex", flexWrap: "wrap", gap: 1 }}>
              {product.badges.map((badge) => (
                <Box component="li" key={badge.id}>
                  <Chip label={badge.label} variant="outlined" />
                </Box>
              ))}
            </Box>
          ) : null}

          <Typography sx={{ mb: 3, whiteSpace: "pre-line" }}>{product.description}</Typography>

          <Button
            variant="contained"
            size="large"
            disabled={!variant}
            onClick={() => {
              if (!variant) return;
              useCartStore.getState().add(brand.slug, variant.id, 1);
              setAdded(true);
            }}
          >
            Add to cart
          </Button>
          <Box role="status" sx={{ mt: 1.5 }}>
            {added ? (
              <Alert severity="success">
                Added to your cart.{" "}
                <Link component={RouterLink} to="/cart">
                  View cart
                </Link>
              </Alert>
            ) : null}
          </Box>
        </Box>
      </Box>
    </Container>
  );
}

export function ProductPage() {
  const { slug = "" } = useParams();
  const brand = useBrand();
  const state = useAsync(`${brand.slug}:${slug}`, (signal) => catalogApi.product(brand.slug, slug, signal));
  usePageTitle(state.status === "ok" ? state.data.title : state.status === "notfound" ? "Page not found" : "Product");

  if (state.status === "loading") return <Loading label="Loading product" />;
  if (state.status === "notfound") return <NotFoundContent />;
  if (state.status === "error") return <LoadError />;
  // Keyed so a new product resets the selected variant and image.
  return <ProductView key={state.data.slug} product={state.data} />;
}
