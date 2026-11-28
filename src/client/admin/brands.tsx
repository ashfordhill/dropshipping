import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import { ThemeProvider } from "@mui/material/styles";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Datagrid, FunctionField, List, TextField as RaTextField, Title, useGetOne, useNotify, useRedirect } from "react-admin";
import { useParams } from "react-router";
import { LAYOUT_PRESET_NAMES, parseBrandConfig, type BrandConfig } from "../../shared/brand/schema.ts";
import { NEUTRAL_BRAND } from "../../shared/brand/neutral.ts";
import { BrandProvider } from "../brand/BrandContext";
import { SectionView } from "../brand/sections";
import { createBrandTheme } from "../brand/theme";
import { Footer, Header } from "../storefront/Layout";
import { adminFetch } from "./api";
import { when } from "./format";

// AD-02, BT-01, BT-05: the brand editor. The brand is its BrandConfig JSON, checked here with the same Zod
// schema the Worker uses, and checked again by the Worker on save. The preview is drawn with the real
// theme factory and the real home sections, so what you see is what the storefront will draw.

export function BrandList() {
  return (
    <List pagination={false} sort={{ field: "slug", order: "ASC" }}>
      <Datagrid rowClick="edit" bulkActionButtons={false}>
        <RaTextField source="name" sortable={false} />
        <RaTextField source="slug" sortable={false} />
        <FunctionField label="Hostnames" sortable={false} render={(r: { hostnames: string[] }) => r.hostnames.join(", ")} />
        <FunctionField label="Check" sortable={false} render={(r: { valid: boolean }) => (r.valid ? "Valid" : "Needs fixing")} />
        <FunctionField label="Updated" sortable={false} render={(r: { updatedAt: string }) => when(r.updatedAt)} />
      </Datagrid>
    </List>
  );
}

function Preview({ brand }: { brand: BrandConfig }) {
  const theme = useMemo(() => createBrandTheme(brand), [brand]);
  const hero = brand.home.filter((s) => s.type === "hero").slice(0, 1);
  const rest = brand.home.filter((s) => s.type !== "hero" && s.type !== "productGrid").slice(0, 3);
  return (
    <Paper variant="outlined" sx={{ overflow: "hidden" }}>
      <ThemeProvider theme={theme}>
        <BrandProvider brand={brand}>
          <Box sx={{ bgcolor: "background.default", color: "text.primary", fontFamily: "inherit" }} aria-label={`Preview of ${brand.name}`} role="region">
            {/* A picture of the storefront, not the storefront: nothing in it can be clicked or tabbed to. */}
            <Box inert>
              <Header />
              {[...hero, ...rest].map((section, i) => (
                <SectionView key={`${section.type}-${i}`} section={section} />
              ))}
              <Footer />
            </Box>
          </Box>
        </BrandProvider>
      </ThemeProvider>
    </Paper>
  );
}

function readObject(text: string): Record<string, any> | null {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, any>) : null;
  } catch {
    return null;
  }
}

const PALETTE = ["primary", "secondary", "background", "surface", "text"] as const;

function BrandEditor({ slug, initial, name }: { slug: string | null; initial: unknown; name: string }) {
  const notify = useNotify();
  const redirect = useRedirect();
  const [text, setText] = useState(() => JSON.stringify(initial, null, 2));
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [lastGood, setLastGood] = useState<BrandConfig | null>(null);
  const object = readObject(text);
  const parsed = useMemo(() => {
    if (!object) return { ok: false as const, issues: ["The text is not valid JSON, or is not an object."] };
    return parseBrandConfig(object);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (parsed.ok) setLastGood(parsed.brand);
  }, [parsed]);

  // The quick fields edit the JSON text, which stays the one source of truth.
  const edit = (change: (draft: Record<string, any>) => void) => {
    const draft = readObject(text);
    if (!draft) return;
    change(draft);
    setText(JSON.stringify(draft, null, 2));
  };

  const save = async () => {
    if (!parsed.ok) return;
    setBusy(true);
    setProblems([]);
    try {
      if (slug) await adminFetch(`/brands/${encodeURIComponent(slug)}`, { method: "PUT", body: JSON.stringify({ config: object }) });
      else await adminFetch("/brands", { method: "POST", body: JSON.stringify({ config: object }) });
      notify("Brand saved. Storefronts pick it up within a minute.", { type: "success" });
      if (!slug) redirect("edit", "brands", parsed.brand.slug);
    } catch (error) {
      const e = error as { message: string };
      setProblems([e.message]);
    } finally {
      setBusy(false);
    }
  };

  const upload = async (field: "logo" | "favicon", file: File | null) => {
    if (!file || !slug) return;
    const form = new FormData();
    form.set("file", file);
    try {
      const result = await adminFetch<{ data: { file: string } }>(`/brands/${encodeURIComponent(slug)}/assets`, { method: "POST", body: form });
      edit((d) => {
        d.assets = { ...(d.assets ?? {}), [field]: result.data.file };
      });
      notify(`Uploaded ${result.data.file}. Save the brand to use it.`, { type: "success" });
    } catch (error) {
      notify((error as Error).message, { type: "error" });
    }
  };

  const field = (read: (d: Record<string, any>) => string, write: (d: Record<string, any>, v: string) => void, label: string, extra: { select?: ReactNode } = {}) => (
    <TextField
      key={label}
      label={label}
      value={object ? read(object) : ""}
      onChange={(e) => edit((d) => write(d, e.target.value))}
      disabled={!object}
      select={Boolean(extra.select)}
      size="small"
      fullWidth
    >
      {extra.select}
    </TextField>
  );

  return (
    <Box sx={{ p: 2 }}>
      <Title title={slug ? `Brand: ${name}` : "New brand"} />
      <Typography variant="h5" component="h1" sx={{ mb: 2 }}>{slug ? name : "New brand"}</Typography>
      <Stack direction={{ xs: "column", lg: "row" }} spacing={3} sx={{ alignItems: "flex-start" }}>
        <Stack spacing={2} sx={{ flex: 1, minWidth: 0, width: "100%" }}>
          <Typography variant="h6" component="h2">Quick settings</Typography>
          {field((d) => d.name ?? "", (d, v) => (d.name = v), "Name")}
          {field((d) => d.tagline ?? "", (d, v) => (d.tagline = v), "Tagline")}
          {field(
            (d) => d.layoutPreset ?? "",
            (d, v) => (d.layoutPreset = v),
            "Layout preset",
            { select: LAYOUT_PRESET_NAMES.map((n) => <MenuItem key={n} value={n}>{n}</MenuItem>) },
          )}
          <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
            {PALETTE.map((key) => (
              <TextField
                key={key}
                label={`Color: ${key}`}
                value={object?.theme?.palette?.[key] ?? ""}
                onChange={(e) => edit((d) => {
                  d.theme = { ...(d.theme ?? {}), palette: { ...(d.theme?.palette ?? {}), [key]: e.target.value } };
                })}
                disabled={!object}
                size="small"
                sx={{ width: 150 }}
                slotProps={{ htmlInput: { spellCheck: false } }}
              />
            ))}
          </Stack>
          {slug ? (
            <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
              <Button component="label" variant="outlined" size="small">
                Upload a logo
                <input type="file" hidden accept="image/png,image/jpeg,image/webp,image/svg+xml" aria-label="Logo file" onChange={(e) => void upload("logo", e.target.files?.[0] ?? null)} />
              </Button>
              <Button component="label" variant="outlined" size="small">
                Upload a favicon
                <input type="file" hidden accept="image/png,image/jpeg,image/webp,image/svg+xml" aria-label="Favicon file" onChange={(e) => void upload("favicon", e.target.files?.[0] ?? null)} />
              </Button>
            </Stack>
          ) : (
            <Typography variant="body2" sx={{ color: "text.secondary" }}>Save the brand first; then you can upload a logo.</Typography>
          )}

          <Typography variant="h6" component="h2">Everything else (JSON)</Typography>
          <TextField
            label="Brand configuration"
            value={text}
            onChange={(e) => setText(e.target.value)}
            multiline
            minRows={14}
            maxRows={30}
            fullWidth
            error={!parsed.ok}
            slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: "ui-monospace, monospace", fontSize: 13 } } }}
            helperText="Home sections, policies, checkout branding, markets and more. Checked as you type."
          />
          {parsed.ok ? (
            <Alert severity="success" role="status">This brand is valid.</Alert>
          ) : (
            <Alert severity="error" role="status">
              <strong>This brand cannot be saved yet:</strong>
              <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                {parsed.issues.slice(0, 12).map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </Box>
            </Alert>
          )}
          {problems.map((p) => (
            <Alert severity="error" key={p}>{p}</Alert>
          ))}
          <Box>
            <Button variant="contained" onClick={() => void save()} disabled={busy || !parsed.ok}>Save brand</Button>
          </Box>
        </Stack>

        <Box sx={{ flex: 1, minWidth: 0, width: "100%" }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 1 }}>
            <Typography variant="h6" component="h2">Live preview</Typography>
            {!parsed.ok ? <Chip size="small" color="warning" label="Showing the last valid version" /> : null}
          </Stack>
          {lastGood ? <Preview brand={lastGood} /> : <Alert severity="info">The preview appears once the brand is valid.</Alert>}
        </Box>
      </Stack>
    </Box>
  );
}

export function BrandEdit() {
  const { id } = useParams();
  const { data, isPending, error } = useGetOne("brands", { id: id ?? "" });
  // The list's copy of a brand has no configuration; wait for the full record.
  if (isPending || (data && !data.config)) return <Box sx={{ p: 2 }}>Loading…</Box>;
  if (error || !data) return <Alert severity="error" sx={{ m: 2 }}>This brand could not be loaded.</Alert>;
  return <BrandEditor key={data.id} slug={data.slug} initial={data.config} name={data.name} />;
}

export function BrandCreate() {
  const starter = { ...NEUTRAL_BRAND, slug: "new-brand", name: "New brand", hostnames: ["new-brand.example.test"], orderPrefix: "NEW" };
  return <BrandEditor slug={null} initial={starter} name="New brand" />;
}
