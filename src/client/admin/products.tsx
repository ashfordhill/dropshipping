import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useState } from "react";
import {
  ArrayInput,
  Create,
  Datagrid,
  Edit,
  FunctionField,
  List,
  NullableBooleanInput,
  NumberInput,
  ReferenceArrayInput,
  ReferenceInput,
  SelectArrayInput,
  SelectInput,
  SimpleForm,
  SimpleFormIterator,
  TextField as RaTextField,
  TextInput,
  useNotify,
  useRecordContext,
  useRefresh,
} from "react-admin";
import { adminFetch } from "./api";
import { money, when } from "./format";

// AD-02, CT-01, CT-03: the product editor. A draft can be saved half filled. Making a product live runs the
// publish gate on the server, and the form shows what is missing, field by field.

const STATUS = [
  { id: "draft", name: "Draft" },
  { id: "live", name: "Live" },
  { id: "retired", name: "Retired" },
];

const filters = [
  <TextInput key="q" source="q" label="Title or slug" alwaysOn />,
  <SelectInput key="status" source="status" label="Status" choices={STATUS} />,
];

export function ProductList() {
  return (
    <List filters={filters} sort={{ field: "title", order: "ASC" }} perPage={25}>
      <Datagrid rowClick="edit" bulkActionButtons={false}>
        <RaTextField source="title" />
        <RaTextField source="slug" />
        <FunctionField label="Status" sortBy="status" render={(r: { status: string }) => STATUS.find((s) => s.id === r.status)?.name ?? r.status} />
        <RaTextField source="variants" sortable={false} />
        <FunctionField label="From" sortable={false} render={(r: { fromCents: number | null }) => (r.fromCents === null ? "" : money(r.fromCents))} />
        <FunctionField label="Updated" sortBy="updatedAt" render={(r: { updatedAt: string }) => when(r.updatedAt)} />
      </Datagrid>
    </List>
  );
}

function ProductImages() {
  const product = useRecordContext<any>();
  const notify = useNotify();
  const refresh = useRefresh();
  const [alt, setAlt] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!product?.id || !product.images) return null;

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
      await adminFetch(`/products/${encodeURIComponent(product.id)}/images`, { method: "POST", body: form });
      notify("Image uploaded.", { type: "success" });
      setAlt("");
      setFile(null);
      refresh();
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (image: { id: string }) => {
    try {
      await adminFetch(`/products/${encodeURIComponent(product.id)}/images/${encodeURIComponent(image.id)}`, { method: "DELETE" });
      notify("Image removed.", { type: "success" });
      refresh();
    } catch (error) {
      notify((error as Error).message, { type: "error" });
    }
  };
  return (
    <Box sx={{ mt: 3, width: "100%" }}>
      <Typography variant="h6" component="h2" sx={{ mb: 1 }}>Images</Typography>
      <Box component="ul" aria-label="Product images" sx={{ listStyle: "none", m: 0, p: 0, display: "flex", gap: 2, flexWrap: "wrap" }}>
        {product.images.map((image: any) => (
          <Box component="li" key={image.id} sx={{ width: 150 }}>
            <Box component="img" src={image.url} alt={image.alt} sx={{ width: 150, height: 150, objectFit: "cover", border: 1, borderColor: "divider" }} />
            <Typography variant="body2" sx={{ wordBreak: "break-word" }}>{image.file}</Typography>
            <Button size="small" color="error" onClick={() => void remove(image)} aria-label={`Remove ${image.file}`}>Remove</Button>
          </Box>
        ))}
      </Box>
      {product.images.length === 0 ? <Typography sx={{ color: "text.secondary" }}>No images yet.</Typography> : null}
      {/* Not a <form>: this sits inside the product's own form. */}
      <Box role="group" aria-label="Upload an image" sx={{ mt: 2 }} onKeyDown={(e) => { if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") { e.preventDefault(); void upload(); } }}>
        <Stack spacing={2} sx={{ maxWidth: 520 }}>
          <Button component="label" variant="outlined">
            {file ? file.name : "Choose an image (PNG, JPG, WebP or SVG, up to 2 MB)"}
            <input type="file" hidden accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="Image file" />
          </Button>
          <TextField label="Describe the picture" value={alt} onChange={(e) => setAlt(e.target.value)} helperText="Needed to upload. Shown to people who cannot see it" />
          {problem ? <Alert severity="error">{problem}</Alert> : null}
          <Box>
            <Button type="button" variant="contained" disabled={busy} onClick={() => void upload()}>Upload image</Button>
          </Box>
        </Stack>
      </Box>
    </Box>
  );
}

function ProductFields({ editing }: { editing: boolean }) {
  return (
    <>
      <TextInput source="title" required fullWidth />
      <TextInput source="slug" required disabled={editing} helperText={editing ? "The slug cannot change: images and links use it" : "Lowercase letters, digits and hyphens"} />
      <TextInput source="description" required multiline fullWidth minRows={3} />
      <SelectInput source="status" choices={STATUS} required helperText="Going live checks the compliance details below" />
      <ReferenceInput source="shippingProfileId" reference="shipping-profiles">
        <SelectInput optionText="name" label="Shipping profile" required />
      </ReferenceInput>
      <TextInput source="variantLabel" label="What the variants are called" helperText='For example "Finish" or "Size"' />
      <ReferenceArrayInput source="brands" reference="brands">
        <SelectArrayInput optionText="name" label="Shown on these brands" />
      </ReferenceArrayInput>
      <ReferenceArrayInput source="collections" reference="collections">
        <SelectArrayInput optionText="title" label="Collections" />
      </ReferenceArrayInput>

      <Typography variant="h6" component="h2" sx={{ mt: 2 }}>Variants</Typography>
      <ArrayInput source="variants" label={false}>
        <SimpleFormIterator inline disableClear>
          <TextInput source="sku" label="SKU" required />
          <TextInput source="title" label="Name" required />
          <NumberInput source="priceCents" label="Price in cents" required min={1} step={1} />
          <TextInput source="currency" label="Currency" defaultValue="USD" />
        </SimpleFormIterator>
      </ArrayInput>

      <Typography variant="h6" component="h2" sx={{ mt: 2 }}>Compliance</Typography>
      <Typography sx={{ color: "text.secondary", mb: 1 }}>
        All of this is needed before a product can go live. Anything with seeds, soil or plant material can never go live. Products for ages 12 and under also need a Children's Product Certificate on file.
      </Typography>
      <NumberInput source="ageGradeMin" label="Youngest age in years (0 for all ages)" min={0} max={99} step={1} />
      <SelectInput
        source="batteries"
        emptyText="Not set"
        choices={[
          { id: "none", name: "No batteries" },
          { id: "included", name: "Batteries included" },
          { id: "required", name: "Batteries required, not included" },
        ]}
      />
      <NullableBooleanInput source="magnets" label="Contains magnets" nullLabel="Not set" falseLabel="No" trueLabel="Yes" />
      <NullableBooleanInput source="smallParts" label="Has small parts" nullLabel="Not set" falseLabel="No" trueLabel="Yes" />
      <NullableBooleanInput source="containsPlantMaterial" label="Contains seeds, soil or plant material" nullLabel="Not set" falseLabel="No" trueLabel="Yes" />
      <NullableBooleanInput source="cpscRegulated" label="CPSC-regulated product" nullLabel="Not set" falseLabel="No" trueLabel="Yes" />
      <TextInput source="cpcFile" label="Children's Product Certificate on file" helperText="A reference to the certificate" />
      <TextInput source="hsCode" label="HS code" helperText="6 to 10 digits, like 9405.42" />
      <TextInput source="countryOfOrigin" label="Country of origin" helperText="Two capital letters, like CN" />
    </>
  );
}

export function ProductEdit() {
  return (
    <Edit mutationMode="pessimistic" title="Edit product" redirect={false}>
      <SimpleForm>
        <ProductFields editing />
        <ProductImages />
      </SimpleForm>
    </Edit>
  );
}

export function ProductCreate() {
  return (
    <Create title="New product" redirect="edit">
      <SimpleForm defaultValues={{ status: "draft", variantLabel: "Option", variants: [{ currency: "USD" }], brands: [], collections: [] }}>
        <ProductFields editing={false} />
      </SimpleForm>
    </Create>
  );
}
