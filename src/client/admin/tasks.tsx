import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useState, type FormEvent } from "react";
import { Datagrid, FunctionField, Link, List, SelectInput, Show, TextField as RaTextField, TextInput, useNotify, useRecordContext, useRedirect, useRefresh } from "react-admin";
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from "../../shared/admin/schemas.ts";
import { ISSUE_CATEGORY_LABELS, type IssueCategory } from "../../shared/support/schemas.ts";
import { centsToDecimal } from "../../shared/money.ts";
import { adminFetch, dollarsToCents, type ServerIssue } from "./api";
import { money, statusName, taskKindName, when } from "./format";

// AD-02, OF-04, OF-05: the operator task inbox. A task is either a job (place an order with a vendor,
// enter its tracking) or a question (the workflow could not go on: retry, refund, or dismiss).

const filters = [
  <TextInput key="q" source="q" label="Order or task" alwaysOn />,
  <SelectInput
    key="status"
    source="status"
    label="Status"
    alwaysOn
    emptyText="All"
    choices={[
      { id: "open", name: "Open" },
      { id: "done", name: "Done" },
    ]}
  />,
];

export function TaskList() {
  return (
    <List filters={filters} filterDefaultValues={{ status: "open" }} sort={{ field: "createdAt", order: "DESC" }} perPage={25}>
      <Datagrid rowClick="show" bulkActionButtons={false}>
        <FunctionField label="Task" sortBy="title" render={(r: { title: string }) => r.title} />
        <FunctionField label="Kind" sortBy="kind" render={(r: { kind: string }) => taskKindName(r.kind)} />
        <RaTextField source="orderNumber" label="Order" sortable={false} />
        <FunctionField label="Status" sortBy="status" render={(r: { status: string }) => (r.status === "open" ? "Open" : "Done")} />
        <FunctionField label="Opened" sortBy="createdAt" render={(r: { createdAt: string }) => when(r.createdAt)} />
      </Datagrid>
    </List>
  );
}

function CopyBlock({ label, text }: { label: string; text: string }) {
  const notify = useNotify();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      notify(`${label} copied.`, { type: "success" });
    } catch {
      notify("Copying is blocked here. Select the text and copy it by hand.", { type: "warning" });
    }
  };
  return (
    <Box sx={{ mb: 2 }}>
      <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", mb: 0.5 }}>
        <Typography component="h3" variant="subtitle1">{label}</Typography>
        <Button size="small" variant="outlined" onClick={copy} aria-label={`Copy ${label}`}>
          Copy
        </Button>
      </Stack>
      <TextField value={text} multiline fullWidth slotProps={{ htmlInput: { readOnly: true, "aria-label": label } }} minRows={4} />
    </Box>
  );
}

type Errors = Record<string, string>;

function useComplete(taskId: string) {
  const notify = useNotify();
  const redirect = useRedirect();
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const run = async (body: unknown, success: string) => {
    setBusy(true);
    setErrors({});
    setProblem(null);
    try {
      await adminFetch(`/tasks/${encodeURIComponent(taskId)}/complete`, { method: "POST", body: JSON.stringify(body) });
      notify(success, { type: "success" });
      refresh();
      redirect("/tasks");
    } catch (error) {
      const e = error as { message: string; body?: { issues?: ServerIssue[] } };
      const next: Errors = {};
      for (const issue of e.body?.issues ?? []) next[issue.path] = issue.message;
      setErrors(next);
      setProblem(e.message);
    } finally {
      setBusy(false);
    }
  };
  return { run, busy, errors, problem };
}

function PlaceForm({ task }: { task: any }) {
  const { run, busy, errors, problem } = useComplete(task.id);
  const currency: string = task.detail.currency ?? "USD";
  const [ref, setRef] = useState("");
  const [cost, setCost] = useState(centsToDecimal(Number(task.detail.estimatedCostCents ?? 0)));
  const [method, setMethod] = useState("");
  const [note, setNote] = useState("");
  const [local, setLocal] = useState<Errors>({});
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const costCents = dollarsToCents(cost);
    const next: Errors = {};
    if (!ref.trim()) next.vendorOrderRef = "Enter the vendor's order number";
    if (costCents === null) next.costCents = "Enter an amount like 6.40";
    if (!method) next.paymentMethod = "Choose how you paid";
    setLocal(next);
    if (Object.keys(next).length > 0) return;
    void run({ vendorOrderRef: ref.trim(), costCents, paymentMethod: method, ...(note.trim() ? { note: note.trim() } : {}) }, "Recorded. The order is confirmed, and a tracking task is open.");
  };
  const err = (key: string) => local[key] ?? errors[key];
  return (
    <Box component="form" onSubmit={submit} noValidate aria-label="Record the vendor order">
      <Typography variant="h6" component="h2" sx={{ mb: 1 }}>After you have placed it</Typography>
      <Typography sx={{ mb: 2, color: "text.secondary" }}>
        Recording the payment is your approval of it. Nothing is paid for you.
      </Typography>
      <Stack spacing={2} sx={{ maxWidth: 520 }}>
        <TextField label="Vendor order number" value={ref} onChange={(e) => setRef(e.target.value)} required error={Boolean(err("vendorOrderRef"))} helperText={err("vendorOrderRef") ?? "The reference the vendor gave you"} />
        <TextField label={`What you paid the vendor (${currency})`} value={cost} onChange={(e) => setCost(e.target.value)} required error={Boolean(err("costCents"))} helperText={err("costCents") ?? "In dollars and cents, shipping included"} slotProps={{ htmlInput: { inputMode: "decimal" } }} />
        <TextField select label="How you paid" value={method} onChange={(e) => setMethod(e.target.value)} required error={Boolean(err("paymentMethod"))} helperText={err("paymentMethod")}>
          {PAYMENT_METHODS.map((m) => (
            <MenuItem key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</MenuItem>
          ))}
        </TextField>
        <TextField label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        {problem ? <Alert severity="error">{problem}</Alert> : null}
        <Box>
          <Button type="submit" variant="contained" disabled={busy}>Confirm the vendor order</Button>
        </Box>
      </Stack>
    </Box>
  );
}

function ApprovePaymentForm({ task }: { task: any }) {
  const { run, busy, problem } = useComplete(task.id);
  const [note, setNote] = useState("");
  const d = task.detail;
  const body = (action: string) => ({ action, ...(note.trim() ? { note: note.trim() } : {}) });
  return (
    <Box>
      <Typography variant="h6" component="h2" sx={{ mb: 1 }}>May we pay {d.vendorName}?</Typography>
      <Typography sx={{ mb: 1 }}>
        {d.quantity} × {d.title} comes to <strong>{money(Number(d.amountCents ?? 0), String(d.currency ?? "USD"))}</strong>, taken from the vendor account balance.
      </Typography>
      <Typography sx={{ mb: 2, color: "text.secondary" }}>
        {d.why} Approving pays the vendor now. Declining pays nothing and puts the line back, so a retry can try another offer.
      </Typography>
      <Stack spacing={2} sx={{ maxWidth: 520 }}>
        <TextField label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        {problem ? <Alert severity="error">{problem}</Alert> : null}
        <Stack direction="row" spacing={1.5} sx={{ flexWrap: "wrap", gap: 1 }}>
          <Button variant="contained" disabled={busy} onClick={() => void run(body("approve"), "Approved. The vendor has been paid; tracking is picked up automatically.")}>Approve payment</Button>
          <Button variant="outlined" color="error" disabled={busy} onClick={() => void run(body("decline"), "Declined. Nothing was paid.")}>Decline</Button>
        </Stack>
      </Stack>
    </Box>
  );
}

function TrackingForm({ task }: { task: any }) {
  const { run, busy, errors, problem } = useComplete(task.id);
  const [carrier, setCarrier] = useState("");
  const [number, setNumber] = useState("");
  const [local, setLocal] = useState<Errors>({});
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next: Errors = {};
    if (!carrier.trim()) next.carrier = "Enter the carrier";
    if (number.trim().length < 3) next.trackingNumber = "Enter the tracking number";
    setLocal(next);
    if (Object.keys(next).length > 0) return;
    void run({ carrier: carrier.trim(), trackingNumber: number.trim() }, "Tracking saved. The customer has been told it shipped.");
  };
  const err = (key: string) => local[key] ?? errors[key];
  return (
    <Box component="form" onSubmit={submit} noValidate aria-label="Enter tracking">
      <Typography variant="h6" component="h2" sx={{ mb: 1 }}>When the vendor ships</Typography>
      <Typography sx={{ mb: 2, color: "text.secondary" }}>Saving this marks the item shipped and emails the customer their tracking.</Typography>
      <Stack spacing={2} sx={{ maxWidth: 520 }}>
        <TextField label="Carrier" value={carrier} onChange={(e) => setCarrier(e.target.value)} required error={Boolean(err("carrier"))} helperText={err("carrier")} />
        <TextField label="Tracking number" value={number} onChange={(e) => setNumber(e.target.value)} required error={Boolean(err("trackingNumber"))} helperText={err("trackingNumber")} />
        {problem ? <Alert severity="error">{problem}</Alert> : null}
        <Box>
          <Button type="submit" variant="contained" disabled={busy}>Save tracking</Button>
        </Box>
      </Stack>
    </Box>
  );
}

function AnswerForm({ task }: { task: any }) {
  const { run, busy, problem } = useComplete(task.id);
  const [note, setNote] = useState("");
  const waiting = task.orderStatus === "needsAttention";
  const body = (action: string) => ({ action, ...(note.trim() ? { note: note.trim() } : {}) });
  return (
    <Box>
      <Typography variant="h6" component="h2" sx={{ mb: 1 }}>What do you want to do?</Typography>
      {waiting ? (
        <Typography sx={{ mb: 2, color: "text.secondary" }}>
          The order is waiting for you. Retrying places it again with the vendor offers; refunding returns the whole payment and closes the order.
        </Typography>
      ) : (
        <Typography sx={{ mb: 2, color: "text.secondary" }}>The order is {statusName(task.orderStatus).toLowerCase()}, so it is not waiting on this task. You can dismiss it once it is dealt with.</Typography>
      )}
      <Stack spacing={2} sx={{ maxWidth: 520 }}>
        <TextField label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        {problem ? <Alert severity="error">{problem}</Alert> : null}
        <Stack direction="row" spacing={1.5} sx={{ flexWrap: "wrap", gap: 1 }}>
          {waiting ? (
            <>
              <Button variant="contained" disabled={busy} onClick={() => void run(body("retry"), "The order is being placed again.")}>Try placing it again</Button>
              <Button variant="contained" color="error" disabled={busy} onClick={() => void run(body("refund"), "The customer is being refunded.")}>Refund the order</Button>
            </>
          ) : null}
          <Button variant="outlined" disabled={busy} onClick={() => void run(body("dismiss"), "Task dismissed.")}>Dismiss</Button>
        </Stack>
      </Stack>
    </Box>
  );
}

// Slice 10: a customer's problem report. Its outcome is a refund, a partial refund or a reshipment, or a decline.
function IssueForm({ task }: { task: any }) {
  const { run, busy, errors, problem } = useComplete(task.id);
  const d = task.detail;
  const total = Number(d.orderTotalCents ?? 0);
  const currency = String(d.currency ?? "USD");
  const [action, setAction] = useState("refund");
  const [amount, setAmount] = useState("");
  const [carrier, setCarrier] = useState("");
  const [tracking, setTracking] = useState("");
  const [note, setNote] = useState("");
  const [local, setLocal] = useState<Errors>({});
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next: Errors = {};
    let body: Record<string, unknown> = { action };
    if (action === "partial_refund") {
      const cents = dollarsToCents(amount);
      if (cents === null || cents <= 0) next.amountCents = "Enter an amount like 5.00";
      else body = { action, amountCents: cents };
    }
    if (action === "reship") {
      if (carrier.trim()) body.carrier = carrier.trim();
      if (tracking.trim()) body.trackingNumber = tracking.trim();
      if (Boolean(carrier.trim()) !== Boolean(tracking.trim())) next.trackingNumber = "Enter both the carrier and the tracking number, or neither";
    }
    setLocal(next);
    if (Object.keys(next).length > 0) return;
    if (note.trim()) body.note = note.trim();
    const done: Record<string, string> = { refund: "Refunded. The customer has been emailed.", partial_refund: "Partly refunded. The customer has been emailed.", reship: "Reshipment recorded. The customer has been emailed.", decline: "Report declined. The customer has been emailed." };
    void run(body, done[action] ?? "Done.");
  };
  const err = (key: string) => local[key] ?? errors[key];
  return (
    <Box component="form" onSubmit={submit} noValidate aria-label="Answer the report">
      <Typography variant="h6" component="h2" sx={{ mb: 1 }}>What the customer says</Typography>
      <Typography sx={{ mb: 0.5 }}><strong>{ISSUE_CATEGORY_LABELS[d.category as IssueCategory] ?? d.category}</strong></Typography>
      <Typography sx={{ mb: 2, whiteSpace: "pre-wrap" }}>{d.description}</Typography>
      {d.photoUrl ? (
        <Box sx={{ mb: 3 }}>
          <Typography component="h3" variant="subtitle1" sx={{ mb: 0.5 }}>Photo from the customer</Typography>
          <Box component="a" href={d.photoUrl} target="_blank" rel="noreferrer" aria-label="Open the customer's photo in a new tab">
            <Box component="img" src={d.photoUrl} alt="The customer's photo of the problem" sx={{ maxWidth: "100%", maxHeight: 360, border: 1, borderColor: "divider" }} />
          </Box>
        </Box>
      ) : (
        <Typography sx={{ mb: 3, color: "text.secondary" }}>No photo was sent.</Typography>
      )}
      <Typography variant="h6" component="h2" sx={{ mb: 1 }}>How do you want to settle it?</Typography>
      <Typography sx={{ mb: 2, color: "text.secondary" }}>
        The order total is {money(total, currency)}. Refunds go back to the customer's card through Stripe. A reshipment is a replacement you arrange with the vendor yourself; recording it tells the customer.
      </Typography>
      <Stack spacing={2} sx={{ maxWidth: 520 }}>
        <TextField select label="Outcome" value={action} onChange={(e) => setAction(e.target.value)}>
          <MenuItem value="refund">Refund what is left of the order</MenuItem>
          <MenuItem value="partial_refund">Refund part of it</MenuItem>
          <MenuItem value="reship">Send a replacement (reship)</MenuItem>
          <MenuItem value="decline">Decline the report</MenuItem>
        </TextField>
        {action === "partial_refund" ? (
          <TextField label={`Amount to refund (${currency})`} value={amount} onChange={(e) => setAmount(e.target.value)} required error={Boolean(err("amountCents"))} helperText={err("amountCents") ?? "In dollars and cents"} slotProps={{ htmlInput: { inputMode: "decimal" } }} />
        ) : null}
        {action === "reship" ? (
          <>
            <TextField label="Carrier (optional)" value={carrier} onChange={(e) => setCarrier(e.target.value)} />
            <TextField label="Tracking number (optional)" value={tracking} onChange={(e) => setTracking(e.target.value)} error={Boolean(err("trackingNumber"))} helperText={err("trackingNumber") ?? "Add it now if you have it; the customer's email and status page show it"} />
          </>
        ) : null}
        <TextField label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} helperText="Kept on the order's record. The customer does not see it" />
        {problem ? <Alert severity="error">{problem}</Alert> : null}
        <Box>
          <Button type="submit" variant="contained" color={action === "decline" ? "inherit" : "primary"} disabled={busy}>
            {action === "refund" ? "Refund" : action === "partial_refund" ? "Refund this amount" : action === "reship" ? "Record the reshipment" : "Decline the report"}
          </Button>
        </Box>
      </Stack>
    </Box>
  );
}

// Slice 10: a Stripe dispute. The evidence Stripe asks for is already gathered; the operator submits it in
// Stripe's dashboard and closes the task here.
function DisputeForm({ task }: { task: any }) {
  const { run, busy, problem } = useComplete(task.id);
  const [note, setNote] = useState("");
  const d = task.detail;
  return (
    <Box>
      <Typography variant="h6" component="h2" sx={{ mb: 1 }}>The customer's bank disputed this payment</Typography>
      <Typography sx={{ mb: 2 }}>
        Reason: <strong>{d.reason}</strong>. Amount: <strong>{money(Number(d.amountCents ?? 0), String(d.currency ?? "USD"))}</strong>.
        {d.dueBy ? <> Stripe needs your answer by <strong>{when(d.dueBy)}</strong>.</> : null}
      </Typography>
      <CopyBlock label="Evidence for Stripe" text={String(d.evidenceText ?? "")} />
      <Typography sx={{ mb: 2, color: "text.secondary" }}>
        Paste this into the dispute in the Stripe dashboard, add anything else you have, and submit it there. Nothing is sent to Stripe for you. Then close this task.
      </Typography>
      <Stack spacing={2} sx={{ maxWidth: 520 }}>
        <TextField label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        {problem ? <Alert severity="error">{problem}</Alert> : null}
        <Box>
          <Button variant="contained" disabled={busy} onClick={() => void run(note.trim() ? { note: note.trim() } : {}, "Task closed.")}>I submitted the evidence</Button>
        </Box>
      </Stack>
    </Box>
  );
}

function TaskDetail() {
  const task = useRecordContext<any>();
  // The list's copy of a task has no details; wait for the full record.
  if (!task?.detail) return <Box sx={{ p: 2 }}>Loading…</Box>;
  const message = task.detail?.message;
  return (
    <Box sx={{ p: 2 }}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", flexWrap: "wrap", mb: 1 }}>
        <Typography variant="h5" component="h1">{task.title}</Typography>
        <Chip label={task.status === "open" ? "Open" : "Done"} variant="outlined" color={task.status === "open" ? "warning" : "success"} sx={{ color: "text.primary", fontWeight: 600 }} />
      </Stack>
      <Typography sx={{ mb: 3, color: "text.secondary" }}>
        {taskKindName(task.kind)} · order <Link to={`/orders/${task.orderId}/show`}>{task.orderNumber}</Link> ({statusName(task.orderStatus).toLowerCase()}) · opened {when(task.createdAt)}
      </Typography>

      {task.status === "done" ? (
        <Alert severity="success">
          Done {when(task.resolvedAt)} by {task.resolvedBy ?? "someone"}.
          {Object.keys(task.resolution ?? {}).length > 0 ? ` ${Object.entries(task.resolution).map(([k, v]) => `${k}: ${String(v)}`).join("; ")}` : ""}
        </Alert>
      ) : (
        <>
          {task.kind === "place_vendor_order" && message ? (
            <Box sx={{ mb: 3 }}>
              <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
                The order message for {task.detail.vendorName} ({message.channel})
              </Typography>
              <Typography sx={{ mb: 2, color: "text.secondary" }}>
                Copy it into {message.channel === "web" ? "the vendor's website" : message.channel}, place the order, then record it below.
              </Typography>
              {message.subject ? (
                <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
                  <Box sx={{ flex: 1 }}><CopyBlock label="Subject in Chinese" text={message.subject.zh} /></Box>
                  <Box sx={{ flex: 1 }}><CopyBlock label="Subject in English" text={message.subject.en} /></Box>
                </Stack>
              ) : null}
              <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
                <Box sx={{ flex: 1 }}><CopyBlock label="Message in Chinese" text={message.zh} /></Box>
                <Box sx={{ flex: 1 }}><CopyBlock label="Message in English" text={message.en} /></Box>
              </Stack>
            </Box>
          ) : null}
          {task.kind === "place_vendor_order" ? <PlaceForm task={task} /> : task.kind === "enter_tracking" ? <TrackingForm task={task} /> : task.kind === "approve_vendor_payment" ? <ApprovePaymentForm task={task} /> : task.kind === "customer_issue" ? <IssueForm task={task} /> : task.kind === "dispute" ? <DisputeForm task={task} /> : <AnswerForm task={task} />}
        </>
      )}
    </Box>
  );
}

export function TaskShow() {
  return (
    <Show title="Task" actions={false}>
      <TaskDetail />
    </Show>
  );
}
