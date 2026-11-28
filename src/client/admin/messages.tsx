import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { Datagrid, FunctionField, List, Show, TextField as RaTextField, TextInput, useRecordContext } from "react-admin";
import { when } from "./format";

// AD-02, Slice 10: messages from the storefront contact form. Read-only; reply by email.

const filters = [<TextInput key="q" source="q" label="Search messages" alwaysOn />];

export function MessageList() {
  return (
    <List filters={filters} sort={{ field: "createdAt", order: "DESC" }} perPage={25}>
      <Datagrid rowClick="show" bulkActionButtons={false}>
        <FunctionField label="From" sortBy="name" render={(r: { name: string }) => r.name} />
        <RaTextField source="email" sortable={false} />
        <RaTextField source="brand" />
        <RaTextField source="orderNumber" label="Order" sortable={false} />
        <FunctionField label="Received" sortBy="createdAt" render={(r: { createdAt: string }) => when(r.createdAt)} />
      </Datagrid>
    </List>
  );
}

function MessageDetail() {
  const m = useRecordContext<any>();
  if (!m) return null;
  return (
    <Box sx={{ p: 2, maxWidth: 720 }}>
      <Typography variant="h5" component="h1" sx={{ mb: 1 }}>Message from {m.name}</Typography>
      <Typography sx={{ mb: 2, color: "text.secondary" }}>
        <a href={`mailto:${m.email}`}>{m.email}</a> · {m.brand} · {when(m.createdAt)}
        {m.orderNumber ? ` · order ${m.orderNumber}` : ""}
      </Typography>
      <Typography sx={{ whiteSpace: "pre-wrap" }}>{m.message}</Typography>
    </Box>
  );
}

export function MessageShow() {
  return (
    <Show title="Message" actions={false}>
      <MessageDetail />
    </Show>
  );
}
