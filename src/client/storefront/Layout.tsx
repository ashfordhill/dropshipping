import Badge from "@mui/material/Badge";
import Box from "@mui/material/Box";
import Container from "@mui/material/Container";
import IconButton from "@mui/material/IconButton";
import InputBase from "@mui/material/InputBase";
import Link from "@mui/material/Link";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useState, type FormEvent } from "react";
import { Link as RouterLink, Outlet, useNavigate } from "react-router";
import { POLICY_SLUGS, brandAssetUrl } from "../../shared/brand/schema.ts";
import { useBrand } from "../brand/BrandContext";
import { LAYOUT_PRESETS } from "../brand/presets";
import { cartCount, useCartLines } from "../cart/store";
import { CartIcon, SearchIcon } from "./icons";

function SearchForm() {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const q = query.trim();
    navigate(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
  };
  return (
    <Box
      component="form"
      role="search"
      action="/search"
      method="get"
      onSubmit={onSubmit}
      sx={{
        display: "flex",
        alignItems: "center",
        border: 1,
        borderColor: "text.secondary",
        borderRadius: 1,
        bgcolor: "background.paper",
        pl: 1.5,
        flex: 1,
        maxWidth: { md: 360 },
      }}
    >
      <InputBase
        name="q"
        type="search"
        placeholder="Search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        slotProps={{ input: { "aria-label": "Search the store" } }}
        sx={{ flex: 1, py: 0.5 }}
      />
      <IconButton type="submit" aria-label="Search" size="small" sx={{ mr: 0.5 }}>
        <SearchIcon />
      </IconButton>
    </Box>
  );
}

export function Header() {
  const brand = useBrand();
  const preset = LAYOUT_PRESETS[brand.layoutPreset];
  const centered = preset.headerAlign === "center";
  const lines = useCartLines(brand.slug);
  const logo = brand.assets.logo ? brandAssetUrl(brand.slug, brand.assets.logo) : null;

  const home = (
    <Link component={RouterLink} to="/" underline="none" color="text.primary" sx={{ display: "inline-flex", alignItems: "center" }}>
      {logo ? (
        <Box component="img" src={logo} alt={brand.name} sx={{ height: 36, width: "auto", maxWidth: "100%" }} />
      ) : (
        <Typography variant="h3" component="span">
          {brand.name}
        </Typography>
      )}
    </Link>
  );
  const count = cartCount(lines);
  const cart = (
    <IconButton component={RouterLink} to="/cart" aria-label={count > 0 ? `Cart, ${count} ${count === 1 ? "item" : "items"}` : "Cart"} color="inherit">
      {count > 0 ? (
        <Badge badgeContent={count} color="primary" max={99}>
          <CartIcon />
        </Badge>
      ) : (
        <CartIcon />
      )}
    </IconButton>
  );

  return (
    <Box component="header" sx={{ borderBottom: 1, borderColor: "divider", bgcolor: "background.default" }}>
      <Container maxWidth="lg" sx={{ py: 1.5 }}>
        <Stack
          direction="row"
          sx={{ alignItems: "center", justifyContent: "space-between", gap: 2, flexWrap: { xs: "wrap", md: "nowrap" } }}
        >
          <Box sx={{ order: { xs: 1, md: centered ? 2 : 1 }, flex: centered ? { md: 1 } : undefined, textAlign: { md: centered ? "center" : "start" } }}>
            {home}
          </Box>
          <Box sx={{ order: { xs: 3, md: centered ? 1 : 2 }, width: { xs: "100%", md: "auto" }, flex: { md: 1 }, display: "flex", justifyContent: centered ? "flex-start" : "center" }}>
            <SearchForm />
          </Box>
          <Box sx={{ order: { xs: 2, md: 3 }, flex: { md: centered ? 1 : undefined }, display: "flex", justifyContent: "flex-end" }}>{cart}</Box>
        </Stack>
      </Container>
    </Box>
  );
}

export function Footer() {
  const brand = useBrand();
  const social = Object.entries(brand.social) as [string, string][];
  return (
    <Box component="footer" sx={{ borderTop: 1, borderColor: "divider", bgcolor: "background.paper", mt: "auto", py: 4 }}>
      <Container maxWidth="lg">
        <Stack spacing={2.5}>
          <Typography variant="h3" component="p">
            {brand.name}
          </Typography>
          <Box component="nav" aria-label="Policies">
            <Stack component="ul" direction="row" sx={{ listStyle: "none", m: 0, p: 0, gap: 2.5, flexWrap: "wrap" }}>
              {POLICY_SLUGS.map((slug) => (
                <li key={slug}>
                  <Link component={RouterLink} to={`/policies/${slug}`}>
                    {brand.policies[slug].title}
                  </Link>
                </li>
              ))}
              <li>
                <Link component={RouterLink} to="/orders/lookup">
                  Order status
                </Link>
              </li>
            </Stack>
          </Box>
          {social.length > 0 ? (
            <Box component="nav" aria-label="Social media">
              <Stack component="ul" direction="row" sx={{ listStyle: "none", m: 0, p: 0, gap: 2.5, flexWrap: "wrap" }}>
                {social.map(([network, url]) => (
                  <li key={network}>
                    <Link href={url} rel="noopener noreferrer" sx={{ textTransform: "capitalize" }}>
                      {network}
                    </Link>
                  </li>
                ))}
              </Stack>
            </Box>
          ) : null}
          {brand.footerNote ? <Typography color="text.secondary">{brand.footerNote}</Typography> : null}
        </Stack>
      </Container>
    </Box>
  );
}

export function Layout() {
  return (
    <Box sx={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <Link
        href="#main"
        sx={{
          position: "absolute",
          left: 8,
          top: -48,
          zIndex: 10,
          bgcolor: "background.paper",
          px: 2,
          py: 1,
          "&:focus": { top: 8 },
        }}
      >
        Skip to content
      </Link>
      <Header />
      <Box component="main" id="main" tabIndex={-1} sx={{ flex: 1, outline: "none" }}>
        <Outlet />
      </Box>
      <Footer />
    </Box>
  );
}
