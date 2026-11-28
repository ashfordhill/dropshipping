import Container from "@mui/material/Container";
import Typography from "@mui/material/Typography";
import { useParams } from "react-router";
import { POLICY_SLUGS, type PolicySlug } from "../../../shared/brand/schema.ts";
import { useBrand } from "../../brand/BrandContext";
import { Markdown } from "../../brand/markdown";
import { ContactForm } from "../../support/ContactForm";
import { usePageTitle } from "../usePageTitle";
import { NotFoundPage } from "./Simple";

function isPolicySlug(value: string | undefined): value is PolicySlug {
  return POLICY_SLUGS.some((slug) => slug === value);
}

export function PolicyPage() {
  const { slug } = useParams();
  const brand = useBrand();
  const policy = isPolicySlug(slug) ? brand.policies[slug] : null;
  usePageTitle(policy?.title ?? "Page not found");
  if (!policy) return <NotFoundPage />;
  // The page title is the h1, so drop the markdown's own leading "# Title" line.
  const body = policy.markdown.replace(/^#\s+.*\n+/, "");
  return (
    <Container maxWidth="md" sx={{ py: 5 }}>
      <Typography variant="h1" component="h1" sx={{ mb: 2 }}>
        {policy.title}
      </Typography>
      <Markdown source={body} />
      {slug === "contact" ? <ContactForm /> : null}
    </Container>
  );
}
