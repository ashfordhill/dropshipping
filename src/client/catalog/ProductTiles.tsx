import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import CardActionArea from "@mui/material/CardActionArea";
import CardContent from "@mui/material/CardContent";
import Typography from "@mui/material/Typography";
import { Link as RouterLink } from "react-router";
import type { ProductSummary } from "../../shared/catalog/types.ts";
import { formatMoney } from "../../shared/money.ts";
import { useBrand } from "../brand/BrandContext";
import { LAYOUT_PRESETS } from "../brand/presets";

export function priceLabel(product: Pick<ProductSummary, "priceCents" | "currency" | "priceVaries">): string {
  const price = formatMoney(product.priceCents, product.currency);
  return product.priceVaries ? `From ${price}` : price;
}

function Tile({ product }: { product: ProductSummary }) {
  const preset = LAYOUT_PRESETS[useBrand().layoutPreset];
  return (
    <Card variant={preset.cardVariant === "outlined" ? "outlined" : "elevation"} sx={{ height: "100%" }}>
      <CardActionArea component={RouterLink} to={`/products/${product.slug}`} sx={{ height: "100%" }}>
        {product.image ? (
          <Box
            component="img"
            src={product.image.url}
            alt={product.image.alt}
            width={640}
            height={640}
            loading="lazy"
            sx={{ display: "block", width: "100%", height: "auto", aspectRatio: "1 / 1", objectFit: "cover" }}
          />
        ) : null}
        <CardContent>
          <Typography variant="h3" component="h3" sx={{ fontSize: "1rem", mb: 0.5 }}>
            {product.title}
          </Typography>
          <Typography>{priceLabel(product)}</Typography>
        </CardContent>
      </CardActionArea>
    </Card>
  );
}

/** A tile grid of products. Two columns on a phone, the preset's tile count on desktop. */
export function ProductTiles({ products, label }: { products: ProductSummary[]; label: string }) {
  const preset = LAYOUT_PRESETS[useBrand().layoutPreset];
  return (
    <Box
      component="ul"
      aria-label={label}
      sx={{
        listStyle: "none",
        m: 0,
        p: 0,
        display: "grid",
        gap: 2,
        gridTemplateColumns: { xs: "repeat(2, 1fr)", md: `repeat(${Math.max(preset.tileColumns.md, 3)}, 1fr)` },
      }}
    >
      {products.map((product) => (
        <Box component="li" key={product.slug}>
          <Tile product={product} />
        </Box>
      ))}
    </Box>
  );
}
