import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Link from "@mui/material/Link";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useEffect, useState } from "react";
import {
  ArrayInput,
  BooleanInput,
  Create,
  DateInput,
  Edit,
  FormDataConsumer,
  List,
  NumberInput,
  SelectInput,
  SimpleForm,
  SimpleFormIterator,
  TextInput,
  useFormIsDirty,
  useListContext,
  useNotify,
  useRecordContext,
  useRedirect,
  useRefresh,
  useInput,
} from "react-admin";
import {
  CANDIDATE_STATUSES,
  CHECKLIST_ITEMS,
  PLATFORMS,
  PLATFORM_LABELS,
  RUBRIC_CRITERIA,
  SAMPLE_LABELS,
  SAMPLE_STATUSES,
  STATUS_LABELS,
  candidateMargin,
  type CandidateStatus,
} from "../../shared/sourcing/candidate.ts";
import { ASSISTED_CHANNELS } from "../../shared/orders/assisted-message.ts";
import { adminFetch, dollarsToCents } from "./api";
import { money } from "./format";

// AD-02, SR-01, SR-02, SR-03: the sourcing screens. A board of candidates by status; an editor with notes, a
// samples log, a rubric, photos, a compliance checklist and a live margin; and a button that turns an approved
// candidate into a product draft with a vendor offer.

const platformChoices = PLATFORMS.map((id) => ({ id, name: PLATFORM_LABELS[id] }));
const statusChoices = CANDIDATE_STATUSES.map((id) => ({ id, name: STATUS_LABELS[id] }));

const filters = [
  <TextInput key="q" source="q" label="Title or notes" alwaysOn />,
  <SelectInput key="platform" source="platform" label="Platform" choices={platformChoices} />,
  <SelectInput key="status" source="status" label="Status" choices={statusChoices} />,
];

function Board() {
  const { data, isPending } = useListContext<any>();
  if (isPending) return <Typography sx={{ p: 2 }}>Loading candidates…</Typography>;
  const rows = data ?? [];
  return (
    <Box role="region" aria-label="Candidate board" tabIndex={0} sx={{ display: "flex", gap: 2, overflowX: "auto", pb: 2, alignItems: "flex-start" }}>
      {CANDIDATE_STATUSES.map((status) => {
        const inColumn = rows.filter((r: any) => r.status === status);
        return (
          <Box key={status} component="section" aria-label={STATUS_LABELS[status]} sx={{ minWidth: 220, flex: "1 0 220px" }}>
            <Typography variant="h6" component="h2" sx={{ fontSize: "1rem", mb: 1 }}>
              {STATUS_LABELS[status]} ({inColumn.length})
            </Typography>
            <Stack component="ul" spacing={1} sx={{ listStyle: "none", m: 0, p: 0 }}>
              {inColumn.map((r: any) => (
                <Paper key={r.id} component="li" variant="outlined" sx={{ p: 1.5 }}>
                  <Link href={`#/candidates/${encodeURIComponent(r.id)}`} underline="hover" sx={{ fontWeight: 600 }}>{r.title}</Link>
                  <Typography variant="body2" sx={{ color: "text.secondary" }}>
                    {PLATFORM_LABELS[r.platform as keyof typeof PLATFORM_LABELS] ?? r.platform}
                    {r.rubricAverage === null ? "" : ` · score ${r.rubricAverage}/5`}
                  </Typography>
                  {r.contributionCents === null ? null : (
                    <Typography variant="body2" sx={{ color: r.contributionCents <= 0 ? "error.dark" : "text.secondary" }}>
                      {money(r.contributionCents, r.currency)} per order
                      {r.breakEvenRoas === null ? "" : ` · break-even ROAS ${r.breakEvenRoas.toFixed(2)}`}
                    </Typography>
                  )}
                </Paper>
              ))}
              {inColumn.length === 0 ? <Typography component="li" variant="body2" sx={{ color: "text.secondary", listStyle: "none" }}>None</Typography> : null}
            </Stack>
          </Box>
        );
      })}
    </Box>
  );
}

// The board scrolls sideways inside its own box; without the sx below the whole page widens to fit seven columns.
export function CandidateList() {
  return (
    <List filters={filters} sort={{ field: "updatedAt", order: "DESC" }} perPage={200} pagination={false} title="Sourcing" sx={{ minWidth: 0, "& .RaList-main": { minWidth: 0 }, "& .RaList-content": { minWidth: 0, overflow: "hidden" } }}>
      <Board />
    </List>
  );
}

/** A whole number of cents. A cleared field means 0, never null, which the server would refuse. */
function CentsInput({ source, label, helperText }: { source: string; label: string; helperText?: string }) {
  return <NumberInput source={source} label={label} min={0} step={1} defaultValue={0} parse={(v: string | number | null) => (v === "" || v === null || v === undefined ? 0 : Number(v))} helperText={helperText ?? false} />;
}

function MarginPanel() {
  const [cac, setCac] = useState("");
  const cacCents = dollarsToCents(cac);
  return (
    <FormDataConsumer>
      {({ formData }) => {
        const m = candidateMargin(
          {
            supplierCostCents: Number(formData.supplierCostCents) || 0,
            agentFeeCents: Number(formData.agentFeeCents) || 0,
            shippingCents: Number(formData.shippingCents) || 0,
            dutyCents: Number(formData.dutyCents) || 0,
            packagingCents: Number(formData.packagingCents) || 0,
            targetPriceCents: Number(formData.targetPriceCents) || 0,
          },
          cacCents ?? undefined,
        );
        const cur = formData.currency || "USD";
        const rows: [string, string][] = [
          ["Selling price", money(m.priceCents, cur)],
          ["Landed cost", money(m.landedCostCents, cur)],
          ["Payment fees (2.9% + 30 cents)", money(m.paymentFeesCents, cur)],
          ["Refund reserve (4%)", money(m.refundReserveCents, cur)],
          ["Contribution before ads", money(m.contributionCents, cur)],
          ["Break-even ROAS", m.breakEvenRoas === null ? "None" : m.breakEvenRoas.toFixed(2)],
          ["Lowest price that breaks even", m.breakEvenPriceCents === null ? "None" : money(m.breakEvenPriceCents, cur)],
        ];
        if (m.profitPerOrderCents !== null) rows.push(["Profit per order after ads", money(m.profitPerOrderCents, cur)]);
        return (
          <Box sx={{ width: "100%", maxWidth: 560 }}>
            <Typography variant="h6" component="h2" sx={{ mb: 1 }}>Margin</Typography>
            <Box component="table" aria-label="Margin" sx={{ borderCollapse: "collapse", width: "100%", mb: 1, "& td, & th": { p: 0.75, borderBottom: 1, borderColor: "divider", textAlign: "left" }, "& td:last-child": { textAlign: "right" } }}>
              <tbody>
                {rows.map(([name, value]) => (
                  <tr key={name}>
                    <th scope="row" style={{ fontWeight: 400 }}>{name}</th>
                    <td>{value}</td>
                  </tr>
                ))}
              </tbody>
            </Box>
            <Stack spacing={1} aria-live="polite">
              {m.warnings.map((w) => (
                <Alert key={w.code} severity={w.level === "error" ? "error" : "warning"}>{w.message}</Alert>
              ))}
            </Stack>
            <TextField label="What one ad purchase costs (dollars)" value={cac} onChange={(e) => setCac(e.target.value)} size="small" sx={{ mt: 2 }} error={cac !== "" && cacCents === null} helperText={cac !== "" && cacCents === null ? "Type an amount like 25 or 24.50" : "Optional. Shows the profit per order after ads"} />
          </Box>
        );
      }}
    </FormDataConsumer>
  );
}

function RubricAverage() {
  return (
    <FormDataConsumer>
      {({ formData }) => {
        const scores = RUBRIC_CRITERIA.map((c) => formData.rubric?.[c.key]).filter((s) => typeof s === "number") as number[];
        if (scores.length === 0) return <></>;
        return <Typography sx={{ mb: 1 }}>Average score {(scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1)} out of 5 ({scores.length} of {RUBRIC_CRITERIA.length} scored).</Typography>;
      }}
    </FormDataConsumer>
  );
}

function RubricField({ criterion }: { criterion: (typeof RUBRIC_CRITERIA)[number] }) {
  return <NumberInput source={`rubric.${criterion.key}`} label={`${criterion.label} (0 to 5)`} min={0} max={5} step={1} helperText={criterion.help} />;
}

function Photos() {
  const record = useRecordContext<any>();
  const notify = useNotify();
  const refresh = useRefresh();
  const [alt, setAlt] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!record?.id || !record.photos) return null;

  const upload = async () => {
    if (!file) {
      setProblem("Choose an image file.");
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("alt", alt);
      await adminFetch(`/candidates/${encodeURIComponent(record.id)}/photos`, { method: "POST", body: form });
      notify("Photo uploaded.", { type: "success" });
      setAlt("");
      setFile(null);
      refresh();
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (photo: { file: string }) => {
    try {
      await adminFetch(`/candidates/${encodeURIComponent(record.id)}/photos/${encodeURIComponent(photo.file)}`, { method: "DELETE" });
      notify("Photo removed.", { type: "success" });
      refresh();
    } catch (error) {
      notify((error as Error).message, { type: "error" });
    }
  };
  return (
    <Box sx={{ mt: 3, width: "100%" }}>
      <Typography variant="h6" component="h2" sx={{ mb: 1 }}>Photos</Typography>
      <Box component="ul" aria-label="Candidate photos" sx={{ listStyle: "none", m: 0, p: 0, display: "flex", gap: 2, flexWrap: "wrap" }}>
        {record.photos.map((photo: any) => (
          <Box component="li" key={photo.file} sx={{ width: 150 }}>
            <Box component="img" src={photo.url} alt={photo.alt} sx={{ width: 150, height: 150, objectFit: "cover", border: 1, borderColor: "divider" }} />
            <Typography variant="body2" sx={{ wordBreak: "break-word" }}>{photo.file}</Typography>
            <Button size="small" color="error" onClick={() => void remove(photo)} aria-label={`Remove ${photo.file}`}>Remove</Button>
          </Box>
        ))}
      </Box>
      {record.photos.length === 0 ? <Typography sx={{ color: "text.secondary" }}>No photos yet. Sample photos you took yourself go here.</Typography> : null}
      {/* Not a <form>: this sits inside the candidate's own form. */}
      <Box role="group" aria-label="Upload a photo" sx={{ mt: 2 }} onKeyDown={(e) => { if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") { e.preventDefault(); void upload(); } }}>
        <Stack spacing={2} sx={{ maxWidth: 520 }}>
          <Button component="label" variant="outlined">
            {file ? file.name : "Choose a photo (PNG, JPG, WebP or SVG, up to 2 MB)"}
            <input type="file" hidden accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="Photo file" />
          </Button>
          <TextField label="Describe the photo" value={alt} onChange={(e) => setAlt(e.target.value)} helperText="Needed to upload" />
          {problem ? <Alert severity="error">{problem}</Alert> : null}
          <Box>
            <Button type="button" variant="contained" disabled={busy} onClick={() => void upload()}>Upload photo</Button>
          </Box>
        </Stack>
      </Box>
    </Box>
  );
}

/** Optional: asks Workers AI for listing text in a brand's voice. The text lands in the form for the operator to edit; it is saved only when they save. */
function ListingDraft() {
  const record = useRecordContext<any>();
  const notify = useNotify();
  const titleField = useInput({ source: "listingTitle" });
  const descriptionField = useInput({ source: "listingDescription" });
  const [brands, setBrands] = useState<{ id: string; name: string }[]>([]);
  const [brand, setBrand] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    void adminFetch("/brands?perPage=100").then((b) => setBrands(b.data.map((r: any) => ({ id: r.id, name: r.name })))).catch(() => setBrands([]));
  }, []);
  if (!record?.id) return null;
  return (
    <FormDataConsumer>
      {({ formData }) => (
        <Stack spacing={1} sx={{ maxWidth: 560, mb: 2 }}>
          <Typography sx={{ color: "text.secondary" }}>
            Optional. Workers AI can translate and rewrite your notes in a brand's voice. It is only a draft: read it, fix it, and save it yourself. It is never published on its own.
          </Typography>
          <TextField select label="Brand voice" size="small" value={brand} onChange={(e) => setBrand(e.target.value)}>
            <MenuItem value="">A plain voice</MenuItem>
            {brands.map((b) => <MenuItem key={b.id} value={b.id}>{b.name}</MenuItem>)}
          </TextField>
          {problem ? <Alert severity="error">{problem}</Alert> : null}
          <Box>
            <Button
              type="button"
              variant="outlined"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setProblem(null);
                try {
                  // The model reads what was last saved, so unsaved note edits are not in it.
                  const out = await adminFetch(`/candidates/${encodeURIComponent(record.id)}/listing-draft`, { method: "POST", body: JSON.stringify(brand ? { brand } : {}) });
                  titleField.field.onChange(out.data.title);
                  descriptionField.field.onChange(out.data.description);
                  notify("Draft written into the listing fields below. Check it, then save.", { type: "info" });
                } catch (error) {
                  setProblem((error as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {formData.listingDescription ? "Write a new draft with AI" : "Draft the listing with AI"}
            </Button>
          </Box>
        </Stack>
      )}
    </FormDataConsumer>
  );
}

const asSelect = { select: true } as const;

/** SR-03: turns an approved candidate into a product draft with one vendor offer. */
function ConvertPanel() {
  const record = useRecordContext<any>();
  const dirty = useFormIsDirty();
  const redirect = useRedirect();
  const notify = useNotify();
  const [vendors, setVendors] = useState<{ id: string; name: string }[]>([]);
  const [profiles, setProfiles] = useState<{ id: string; name: string }[]>([]);
  const [brandChoices, setBrandChoices] = useState<{ id: string; name: string }[]>([]);
  const [slug, setSlug] = useState("");
  const [sku, setSku] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [channel, setChannel] = useState<string>("wechat");
  const [vendorSku, setVendorSku] = useState("");
  const [profileId, setProfileId] = useState("");
  const [brandId, setBrandId] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const open = record?.status === "approved" && !record.productId;
  useEffect(() => {
    if (!open) return;
    void adminFetch("/vendors?perPage=100").then((b) => setVendors(b.data.filter((v: any) => v.active).map((v: any) => ({ id: v.id, name: v.name })))).catch(() => undefined);
    void adminFetch("/shipping-profiles").then((b) => setProfiles(b.data)).catch(() => undefined);
    void adminFetch("/brands?perPage=100").then((b) => setBrandChoices(b.data.map((r: any) => ({ id: r.id, name: r.name })))).catch(() => undefined);
  }, [open]);

  if (!record?.id) return null;
  if (record.productId) {
    return (
      <Alert severity="success" sx={{ mt: 3, maxWidth: 560 }}>
        This candidate became the product draft <Link href={`#/products/${encodeURIComponent(record.productId)}`}>{record.productId}</Link>. Finish its compliance details there before it can go live.
      </Alert>
    );
  }
  if (record.status !== "approved") {
    return (
      <Box sx={{ mt: 3, maxWidth: 560 }}>
        <Typography variant="h6" component="h2" sx={{ mb: 1 }}>Make a product draft</Typography>
        <Typography sx={{ color: "text.secondary" }}>Approve this candidate and save it first. Then you can turn it into a product draft with a vendor offer.</Typography>
      </Box>
    );
  }

  const submit = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const out = await adminFetch(`/candidates/${encodeURIComponent(record.id)}/convert`, {
        method: "POST",
        body: JSON.stringify({
          slug,
          sku,
          vendorId,
          adapter: "assisted",
          adapterConfig: JSON.stringify({ channel }),
          vendorSku,
          shippingProfileId: profileId,
          brands: brandId ? [brandId] : [],
        }),
      });
      notify("Product draft made. Finish its compliance details before it can go live.", { type: "success" });
      redirect("edit", "products", out.data.productId);
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box sx={{ mt: 3, width: "100%" }}>
      <Typography variant="h6" component="h2" sx={{ mb: 1 }}>Make a product draft</Typography>
      <Typography sx={{ color: "text.secondary", mb: 1 }}>
        Creates a draft product with one variant at the selling price and a vendor offer at the supplier cost, and copies the photos. It is never live: the compliance gate runs when you try to publish it.
      </Typography>
      {/* Not a <form>: this sits inside the candidate's own form. */}
      <Box role="group" aria-label="Make a product draft">
        <Stack spacing={2} sx={{ maxWidth: 560 }}>
          <TextField label="Product slug" value={slug} onChange={(e) => setSlug(e.target.value)} helperText="Lowercase letters, digits and hyphens. It cannot change later" required />
          <TextField label="SKU" value={sku} onChange={(e) => setSku(e.target.value)} helperText="The variant's id, like FAN-1" required />
          <TextField {...asSelect} label="Vendor" value={vendorId} onChange={(e) => setVendorId(e.target.value)} required>
            <MenuItem value="">Choose a vendor</MenuItem>
            {vendors.map((v) => <MenuItem key={v.id} value={v.id}>{v.name}</MenuItem>)}
          </TextField>
          <TextField {...asSelect} label="How the vendor is reached" value={channel} onChange={(e) => setChannel(e.target.value)} helperText="A person places each order (assisted). Other adapters can be set on the offer later">
            {ASSISTED_CHANNELS.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
          </TextField>
          <TextField label="The vendor's own item code" value={vendorSku} onChange={(e) => setVendorSku(e.target.value)} />
          <TextField {...asSelect} label="Shipping profile" value={profileId} onChange={(e) => setProfileId(e.target.value)} required>
            <MenuItem value="">Choose a shipping profile</MenuItem>
            {profiles.map((p) => <MenuItem key={p.id} value={p.id}>{p.name}</MenuItem>)}
          </TextField>
          <TextField {...asSelect} label="Show on this brand" value={brandId} onChange={(e) => setBrandId(e.target.value)}>
            <MenuItem value="">No brand yet</MenuItem>
            {brandChoices.map((b) => <MenuItem key={b.id} value={b.id}>{b.name}</MenuItem>)}
          </TextField>
          {dirty ? <Alert severity="info">Save your changes first. The draft is made from what is saved.</Alert> : null}
          {problem ? <Alert severity="error">{problem}</Alert> : null}
          <Box>
            <Button type="button" variant="contained" disabled={busy || dirty || !slug || !sku || !vendorId || !profileId} onClick={() => void submit()}>Create product draft</Button>
          </Box>
        </Stack>
      </Box>
    </Box>
  );
}

function CandidateFields() {
  const record = useRecordContext<any>();
  return (
    <>
      <TextInput source="title" required fullWidth />
      <SelectInput source="platform" choices={platformChoices} required defaultValue="other" label="Found on" />
      <TextInput source="sourceUrl" label="Link to the original" fullWidth helperText="Starts with http:// or https://" />
      <SelectInput source="status" choices={statusChoices} required defaultValue="idea" disabled={record?.status === "converted"} helperText="Approving needs the two required checklist items ticked. A product draft is made with the button below, not here" />
      <TextInput source="trendNotes" label="Trend notes" multiline fullWidth minRows={3} helperText="Why it sells, what you saw, links to videos. Chinese or English" />
      {record?.sourceUrl && /^https?:\/\//i.test(record.sourceUrl) ? (
        <Typography sx={{ mb: 1 }}><Link href={record.sourceUrl} target="_blank" rel="noopener noreferrer">Open the original listing</Link></Typography>
      ) : null}

      <Typography variant="h6" component="h2" sx={{ mt: 2 }}>Costs and price</Typography>
      <Typography sx={{ color: "text.secondary", mb: 1 }}>All amounts are in cents, so 600 is $6.00. Use your real quotes once you have them.</Typography>
      <CentsInput source="targetPriceCents" label="Selling price (cents)" />
      <CentsInput source="supplierCostCents" label="Supplier cost (cents)" />
      <CentsInput source="agentFeeCents" label="Agent fee (cents)" />
      <CentsInput source="shippingCents" label="DDP shipping (cents)" />
      <CentsInput source="dutyCents" label="Duty (cents)" helperText="Only when the shipping line is not DDP" />
      <CentsInput source="packagingCents" label="Packaging and insert (cents)" />
      <TextInput source="currency" label="Currency" defaultValue="USD" />
      <MarginPanel />

      <Typography variant="h6" component="h2" sx={{ mt: 3 }}>Samples</Typography>
      <ArrayInput source="samples" label={false}>
        <SimpleFormIterator inline disableClear>
          <TextInput source="label" label="Sample" required />
          <SelectInput source="status" label="Status" choices={SAMPLE_STATUSES.map((id) => ({ id, name: SAMPLE_LABELS[id] }))} defaultValue="requested" />
          <TextInput source="trackingNumber" label="Tracking number" />
          <CentsInput source="costCents" label="Cost (cents)" />
          <DateInput source="date" label="Date" />
          <TextInput source="note" label="Notes" />
        </SimpleFormIterator>
      </ArrayInput>

      <Typography variant="h6" component="h2" sx={{ mt: 3 }}>Evaluation rubric</Typography>
      <RubricAverage />
      {RUBRIC_CRITERIA.map((criterion) => <RubricField key={criterion.key} criterion={criterion} />)}
      <TextInput source="rubricNotes" label="Evaluation notes" multiline fullWidth minRows={2} />

      <Typography variant="h6" component="h2" sx={{ mt: 3 }}>Compliance checklist</Typography>
      <Typography sx={{ color: "text.secondary", mb: 1 }}>The first two must be ticked before a candidate can be approved. The product's own compliance data is filled in later, in the product editor.</Typography>
      {CHECKLIST_ITEMS.map((item) => <BooleanInput key={item.key} source={`checklist.${item.key}`} label={item.required ? `${item.label} (required)` : item.label} />)}

      <Typography variant="h6" component="h2" sx={{ mt: 3 }}>Listing text</Typography>
      <ListingDraft />
      <TextInput source="listingTitle" label="Listing title" fullWidth helperText="Becomes the product's title. Left empty, the candidate's title is used" />
      <TextInput source="listingDescription" label="Listing description" multiline fullWidth minRows={3} />
    </>
  );
}

export function CandidateEdit() {
  return (
    <Edit mutationMode="pessimistic" title="Edit candidate" redirect={false}>
      <SimpleForm>
        <CandidateFields />
        <Photos />
        <ConvertPanel />
      </SimpleForm>
    </Edit>
  );
}

export function CandidateCreate() {
  return (
    <Create title="New candidate" redirect="edit">
      <SimpleForm defaultValues={{ status: "idea" satisfies CandidateStatus, platform: "other", currency: "USD", samples: [], checklist: {}, rubric: {} }}>
        <CandidateFields />
      </SimpleForm>
    </Create>
  );
}

