import { BooleanField, BooleanInput, Create, Datagrid, Edit, FunctionField, List, NumberInput, ReferenceField, ReferenceInput, SelectInput, SimpleForm, TextField, TextInput } from "react-admin";
import { OFFER_ADAPTERS } from "../../shared/admin/schemas.ts";
import { money } from "./format";

// AD-02, OF-05: vendors and the offers that say which vendor supplies which variant, through which adapter.
// Vendor payment waits for the operator's approval unless the vendor has auto-pay on, and then only a payment
// at or below its limit is made without it.

export function VendorList() {
  return (
    <List sort={{ field: "name", order: "ASC" }}>
      <Datagrid rowClick="edit" bulkActionButtons={false}>
        <TextField source="name" />
        <TextField source="id" label="Id" />
        <TextField source="offers" sortable={false} />
        <BooleanField source="autoPay" label="Auto-pay" sortable={false} />
        <FunctionField label="Auto-pay limit" sortable={false} render={(r: { autoPay: boolean; autoPayLimitCents: number; autoPayLimitCurrency: string }) => (r.autoPay ? money(r.autoPayLimitCents, r.autoPayLimitCurrency) : "Off")} />
        <BooleanField source="active" sortable={false} />
      </Datagrid>
    </List>
  );
}

const vendorFields = (editing: boolean) => (
  <>
    <TextInput source="id" label="Id" required disabled={editing} helperText="Lowercase letters, digits and hyphens" />
    <TextInput source="name" required />
    <TextInput source="notes" multiline fullWidth minRows={2} helperText="For you. Never shown to customers" />
    <BooleanInput source="active" defaultValue />
    <BooleanInput source="autoPay" label="Pay this vendor automatically" defaultValue={false} helperText="Off by default: every payment waits for you to approve it" />
    <NumberInput source="autoPayLimitCents" label="Auto-pay limit for each payment, in cents" min={0} step={1} defaultValue={0} helperText="A payment at or below this is made automatically; one above it always waits for you" />
    <TextInput source="autoPayLimitCurrency" label="Limit currency" defaultValue="USD" helperText="A payment in another currency always waits for you" />
  </>
);

export const VendorEdit = () => (
  <Edit mutationMode="pessimistic" title="Edit vendor">
    <SimpleForm>{vendorFields(true)}</SimpleForm>
  </Edit>
);
export const VendorCreate = () => (
  <Create title="New vendor" redirect="list">
    <SimpleForm>{vendorFields(false)}</SimpleForm>
  </Create>
);

const filters = [
  <ReferenceInput key="vendorId" source="vendorId" reference="vendors" alwaysOn>
    <SelectInput optionText="name" label="Vendor" />
  </ReferenceInput>,
  <TextInput key="variantId" source="variantId" label="Variant" />,
];

export function OfferList() {
  return (
    <List filters={filters} sort={{ field: "variantId", order: "ASC" }}>
      <Datagrid rowClick="edit" bulkActionButtons={false}>
        <TextField source="variantId" label="Variant" />
        <ReferenceField source="vendorId" reference="vendors" label="Vendor" link={false} sortable>
          <TextField source="name" />
        </ReferenceField>
        <TextField source="priority" label="Priority" />
        <TextField source="adapter" />
        <TextField source="adapterConfig" label="Adapter settings" sortable={false} />
        <FunctionField label="Cost" sortBy="costCents" render={(r: { costCents: number; currency: string }) => money(r.costCents, r.currency)} />
        <BooleanField source="active" sortable={false} />
      </Datagrid>
    </List>
  );
}

const offerFields = (editing: boolean) => (
  <>
    <TextInput source="id" label="Id" required disabled={editing} helperText="Usually the vendor id and the SKU" />
    <ReferenceInput source="vendorId" reference="vendors">
      <SelectInput optionText="name" label="Vendor" required />
    </ReferenceInput>
    <TextInput source="variantId" label="Variant" required helperText="The variant's id, which is its SKU" />
    <NumberInput source="priority" required min={0} max={9} step={1} helperText="0 is tried first; higher numbers are fallbacks" defaultValue={0} />
    <SelectInput source="adapter" choices={OFFER_ADAPTERS.map((id) => ({ id, name: id }))} required defaultValue="assisted" helperText="cj and buckydrop call the vendor's API (their keys are set as secrets); assisted is placed by hand" />
    <TextInput source="adapterConfig" label="Adapter settings (JSON)" multiline fullWidth minRows={2} defaultValue="{}" helperText={'assisted: {"channel": "wechat"} (or whatsapp, email, web). cj: {"logisticName": "...", "fromCountryCode": "CN"}. buckydrop: {"spuCode": "...", "platform": "TB", "productPriceCny": 12.34, "contactPhone": "<the store\'s number>"}'} />
    <TextInput source="vendorSku" label="The vendor's own item code" helperText="For cj, the CJ variant id; for buckydrop, its skuCode" />
    <NumberInput source="costCents" label="Expected cost in cents" required min={0} step={1} />
    <TextInput source="currency" defaultValue="USD" />
    <BooleanInput source="active" defaultValue />
  </>
);

export const OfferEdit = () => (
  <Edit mutationMode="pessimistic" title="Edit vendor offer">
    <SimpleForm>{offerFields(true)}</SimpleForm>
  </Edit>
);
export const OfferCreate = () => (
  <Create title="New vendor offer" redirect="list">
    <SimpleForm>{offerFields(false)}</SimpleForm>
  </Create>
);
