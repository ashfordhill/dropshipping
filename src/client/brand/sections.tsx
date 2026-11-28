import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Container from "@mui/material/Container";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import CardActionArea from "@mui/material/CardActionArea";
import { useId, useState, type ComponentType } from "react";
import { Link as RouterLink } from "react-router";
import type { BrandSection } from "../../shared/brand/schema.ts";
import { catalogApi } from "../catalog/api";
import { ProductTiles } from "../catalog/ProductTiles";
import { useAsync } from "../catalog/useAsync";
import { useBrand } from "./BrandContext";
import { LAYOUT_PRESETS } from "./presets";

type SectionOf<T extends BrandSection["type"]> = Extract<BrandSection, { type: T }>;

function Heading({ id, children }: { id: string; children: string }) {
  return (
    <Typography id={id} variant="h2" component="h2" sx={{ mb: 3 }}>
      {children}
    </Typography>
  );
}

function Hero({ section }: { section: SectionOf<"hero"> }) {
  const preset = LAYOUT_PRESETS[useBrand().layoutPreset];
  const centered = preset.heroAlign === "center";
  return (
    <Box sx={{ bgcolor: preset.heroBand === "tinted" ? "background.paper" : "transparent", py: { xs: 5, md: 9 } }}>
      <Container maxWidth="md">
        <Stack spacing={2.5} sx={{ alignItems: centered ? "center" : "flex-start", textAlign: centered ? "center" : "start" }}>
          <Typography variant="h1" component="h1">
            {section.headline}
          </Typography>
          <Typography sx={{ fontSize: "1.125rem", maxWidth: 560 }}>{section.subhead}</Typography>
          <Button variant="contained" size="large" href={section.ctaHref}>
            {section.ctaLabel}
          </Button>
        </Stack>
      </Container>
    </Box>
  );
}

function CollectionGrid({ section }: { section: SectionOf<"collectionGrid"> }) {
  const preset = LAYOUT_PRESETS[useBrand().layoutPreset];
  const headingId = useId();
  return (
    <Container component="section" aria-labelledby={headingId} id={section.id} maxWidth="lg">
      <Heading id={headingId}>{section.title}</Heading>
      <Box
        component="ul"
        sx={{
          listStyle: "none",
          m: 0,
          p: 0,
          display: "grid",
          gap: 2,
          gridTemplateColumns: { xs: `repeat(${preset.tileColumns.xs}, 1fr)`, md: `repeat(${preset.tileColumns.md}, 1fr)` },
        }}
      >
        {section.items.map((item) => (
          <Box component="li" key={item.slug}>
            <Card sx={{ height: "100%" }}>
              <CardActionArea component={RouterLink} to={`/collections/${item.slug}`} sx={{ height: "100%" }}>
                <CardContent>
                  <Typography variant="h3" component="h3" sx={{ mb: 0.5 }}>
                    {item.label}
                  </Typography>
                  <Typography color="text.secondary">{item.blurb}</Typography>
                </CardContent>
              </CardActionArea>
            </Card>
          </Box>
        ))}
      </Box>
    </Container>
  );
}

function ProductGrid({ section }: { section: SectionOf<"productGrid"> }) {
  const headingId = useId();
  const brand = useBrand();
  const slugs = section.productSlugs;
  const state = useAsync(slugs.length > 0 ? `${brand.slug}:${slugs.join(",")}` : null, (signal) =>
    catalogApi.productsBySlugs(brand.slug, slugs, signal),
  );
  const products = state.status === "ok" ? state.data : [];
  return (
    <Container component="section" aria-labelledby={headingId} id={section.id} maxWidth="lg">
      <Heading id={headingId}>{section.title}</Heading>
      {products.length > 0 ? (
        <ProductTiles products={products} label={section.title} />
      ) : (
        <Typography color="text.secondary">{state.status === "loading" && slugs.length > 0 ? "Loading products…" : section.emptyMessage}</Typography>
      )}
    </Container>
  );
}

function Story({ section }: { section: SectionOf<"story"> }) {
  const headingId = useId();
  return (
    <Container component="section" aria-labelledby={headingId} id={section.id} maxWidth="md">
      <Heading id={headingId}>{section.title}</Heading>
      <Typography sx={{ fontSize: "1.0625rem" }}>{section.body}</Typography>
    </Container>
  );
}

function TrustBadges({ section }: { section: SectionOf<"trustBadges"> }) {
  return (
    <Container component="section" aria-label="Why shop with us" id={section.id} maxWidth="lg">
      <Box
        component="ul"
        sx={{ listStyle: "none", m: 0, p: 0, display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: `repeat(${section.items.length}, 1fr)` } }}
      >
        {section.items.map((item) => (
          <Box component="li" key={item.label} sx={{ bgcolor: "background.paper", p: 2.5, borderRadius: 1 }}>
            <Typography variant="h3" component="h3" sx={{ mb: 0.5 }}>
              {item.label}
            </Typography>
            <Typography color="text.secondary">{item.detail}</Typography>
          </Box>
        ))}
      </Box>
    </Container>
  );
}

function Newsletter({ section }: { section: SectionOf<"newsletter"> }) {
  const headingId = useId();
  const [submitted, setSubmitted] = useState(false);
  return (
    <Container component="section" aria-labelledby={headingId} id={section.id} maxWidth="sm">
      <Heading id={headingId}>{section.title}</Heading>
      <Typography sx={{ mb: 2 }}>{section.body}</Typography>
      {/* No sign-up backend or consent gate exists yet (Slice 11), so nothing is sent. */}
      <Stack
        component="form"
        direction={{ xs: "column", sm: "row" }}
        spacing={1.5}
        onSubmit={(event) => {
          event.preventDefault();
          setSubmitted(true);
        }}
      >
        <TextField label="Email address" type="email" size="small" required autoComplete="email" sx={{ flex: 1 }} />
        <Button type="submit" variant="contained">
          {section.buttonLabel}
        </Button>
      </Stack>
      {submitted ? (
        <Typography role="status" sx={{ mt: 1.5 }}>
          Sign-up is not connected yet. Nothing was sent.
        </Typography>
      ) : null}
    </Container>
  );
}

// BT-03: home pages are lists of typed sections. Adding a section type means adding
// it to the schema and to this registry; the compiler enforces both.
export const SECTION_REGISTRY: { [K in BrandSection["type"]]: ComponentType<{ section: SectionOf<K> }> } = {
  hero: Hero,
  collectionGrid: CollectionGrid,
  productGrid: ProductGrid,
  story: Story,
  trustBadges: TrustBadges,
  newsletter: Newsletter,
};

export function SectionView({ section }: { section: BrandSection }) {
  const Component = SECTION_REGISTRY[section.type] as ComponentType<{ section: BrandSection }>;
  return <Component section={section} />;
}
