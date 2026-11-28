import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";
import { useState } from "react";
import { Confirm, Datagrid, FunctionField, List, NumberField, SelectInput, Show, TextField, TextInput, useNotify, useRecordContext, useRefresh, Link } from "react-admin";
import { adminFetch } from "./api";
import { money, statusName, STATUS_CHOICES, taskKindName, when } from "./format";

// AD-02: orders, with the timeline from order_events and a refund through Stripe.

const filters = [
  <TextInput key="q" source="q" label="Order number or email" alwaysOn />,
  <SelectInput key="status" source="status" label="Status" choices={STATUS_CHOICES} />,
];

export function OrderList() {
  return (
    <List filters={filters} sort={{ field: "createdAt", order: "DESC" }} perPage={25}>
      <Datagrid rowClick="show" bulkActionButtons={false}>
        <TextField source="number" label="Order" />
        <TextField source="brand" />
        <FunctionField label="Status" sortBy="status" render={(r: { status: string }) => statusName(r.status)} />
        <TextField source="email" />
        <FunctionField label="Total" sortBy="totalCents" render={(r: { totalCents: number; currency: string }) => money(r.totalCents, r.currency)} />
        <NumberField source="openTasks" label="Open tasks" sortable={false} />
        <FunctionField label="Placed" sortBy="createdAt" render={(r: { createdAt: string }) => when(r.createdAt)} />
      </Datagrid>
    </List>
  );
}

function Heading({ children }: { children: string }) {
  return (
    <Typography variant="h6" component="h2" sx={{ mt: 3, mb: 1 }}>
      {children}
    </Typography>
  );
}

function RefundButton({ order }: { order: any }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const notify = useNotify();
  const refresh = useRefresh();
  const refund = async () => {
    setBusy(true);
    try {
      await adminFetch(`/orders/${order.id}/refund`, { method: "POST", body: JSON.stringify({}) });
      notify("The order was refunded in full.", { type: "success" });
      refresh();
    } catch (error) {
      notify((error as Error).message, { type: "error" });
    } finally {
      setBusy(false);
      setOpen(false);
    }
  };
  return (
    <>
      <Button variant="contained" color="error" onClick={() => setOpen(true)} disabled={busy}>
        Refund the whole order
      </Button>
      <Confirm
        isOpen={open}
        loading={busy}
        title={`Refund ${order.number}?`}
        content={`${money(order.totalCents, order.currency)} goes back to the customer through Stripe, and the order is closed. This cannot be undone.`}
        confirm="Refund"
        onConfirm={refund}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

function OrderDetail() {
  const order = useRecordContext<any>();
  // The list's copy of an order has no items or timeline; wait for the full record.
  if (!order?.items) return <Box sx={{ p: 2 }}>Loading…</Box>;
  const a = order.shippingAddress ?? {};
  return (
    <Box sx={{ p: 2 }}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", flexWrap: "wrap" }}>
        <Typography variant="h5" component="h1">
          Order {order.number}
        </Typography>
        <Chip label={statusName(order.status)} variant="outlined" color={order.status === "needsAttention" || order.status === "late" ? "warning" : "default"} sx={{ color: "text.primary", fontWeight: 600 }} />
        <Typography sx={{ color: "text.secondary" }}>{order.brand} · placed {when(order.createdAt)}</Typography>
      </Stack>
      {order.canRefund ? (
        <Box sx={{ mt: 2 }}>
          <RefundButton order={order} />
        </Box>
      ) : (
        <Alert severity="info" sx={{ mt: 2 }}>
          {order.status === "refunded"
            ? "This order was refunded."
            : "Whole-order refunds are open for orders that are delayed or need attention. Refunds for orders that have shipped come with the support tools."}
        </Alert>
      )}

      <Heading>Customer</Heading>
      <Typography>{order.customerName} · {order.email}</Typography>
      <Typography sx={{ whiteSpace: "pre-line" }}>
        {[a.name, a.line1, a.line2, [a.city, a.state, a.postalCode].filter(Boolean).join(", "), a.country].filter(Boolean).join("\n")}
      </Typography>
      <Typography sx={{ mt: 1, color: "text.secondary" }}>
        Promised to ship by {when(order.promisedShipBy) || "—"}; our own deadline {when(order.shipByAt) || "—"}.
      </Typography>

      <Heading>Items</Heading>
      <Table size="small" aria-label="Items">
        <TableHead>
          <TableRow>
            <TableCell>Item</TableCell>
            <TableCell>SKU</TableCell>
            <TableCell align="right">Quantity</TableCell>
            <TableCell align="right">Price</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {order.items.map((i: any) => (
            <TableRow key={i.id}>
              <TableCell>{i.title}{i.variantTitle ? ` — ${i.variantTitle}` : ""}</TableCell>
              <TableCell>{i.sku}</TableCell>
              <TableCell align="right">{i.quantity}</TableCell>
              <TableCell align="right">{money(i.unitPriceCents, order.currency)}</TableCell>
            </TableRow>
          ))}
          <TableRow>
            <TableCell colSpan={3}>Shipping {money(order.shippingCents, order.currency)}{order.discountCents ? `, discount −${money(order.discountCents, order.currency)}` : ""}</TableCell>
            <TableCell align="right"><strong>{money(order.totalCents, order.currency)}</strong></TableCell>
          </TableRow>
        </TableBody>
      </Table>

      <Heading>Vendor orders</Heading>
      {order.fulfillments.length === 0 ? (
        <Typography sx={{ color: "text.secondary" }}>Nothing has been placed with a vendor yet.</Typography>
      ) : (
        <Table size="small" aria-label="Vendor orders">
          <TableHead>
            <TableRow>
              <TableCell>Vendor</TableCell>
              <TableCell>Status</TableCell>
              <TableCell>Vendor reference</TableCell>
              <TableCell align="right">Cost</TableCell>
              <TableCell>Paid by</TableCell>
              <TableCell>Tracking</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {order.fulfillments.map((f: any) => (
              <TableRow key={f.id}>
                <TableCell>{f.vendor} ({f.adapter})</TableCell>
                <TableCell>{f.status}</TableCell>
                <TableCell>{f.vendorOrderRef === "pending" ? "Waiting for the operator" : f.vendorOrderRef}</TableCell>
                <TableCell align="right">{money(f.costCents, f.currency)}</TableCell>
                <TableCell>{f.paymentMethod ? f.paymentMethod.replace(/_/g, " ") : "—"}</TableCell>
                <TableCell>{f.trackingNumber ? `${f.carrier}: ${f.trackingNumber}` : "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <Heading>Tasks</Heading>
      {order.tasks.length === 0 ? (
        <Typography sx={{ color: "text.secondary" }}>No tasks for this order.</Typography>
      ) : (
        <Box component="ul" aria-label="Tasks" sx={{ m: 0, pl: 3 }}>
          {order.tasks.map((t: any) => (
            <li key={t.id}>
              <Link to={`/tasks/${encodeURIComponent(t.id)}/show`}>{t.title}</Link> — {taskKindName(t.kind)}, {t.status === "open" ? "open" : "done"}
            </li>
          ))}
        </Box>
      )}

      <Heading>Timeline</Heading>
      <Box component="ol" aria-label="Timeline" sx={{ m: 0, pl: 3 }}>
        {order.events.map((e: any) => (
          <li key={e.id}>
            <Typography component="span" sx={{ color: "text.secondary" }}>{when(e.occurredAt)} · {e.actor} · </Typography>
            {e.text}
          </li>
        ))}
      </Box>
    </Box>
  );
}

export function OrderShow() {
  return (
    <Show title="Order" actions={false}>
      <OrderDetail />
    </Show>
  );
}
