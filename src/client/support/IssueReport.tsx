import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useState, type FormEvent } from "react";
import { ISSUE_CATEGORIES, ISSUE_CATEGORY_LABELS, MAX_PHOTO_BYTES } from "../../shared/support/schemas.ts";
import { useBrand } from "../brand/BrandContext";
import { ApiError } from "../cart/api";
import { supportApi } from "./api";

// Slice 10: "Something wrong with this order?" on the status page. The order number and email are the ones the
// customer just used to look the order up, so the report is proved the same way (OF-07, NG-02).

export function IssueReport({ orderNumber, email }: { orderNumber: string; email: string }) {
  const brand = useBrand();
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!category) next.category = "Choose what went wrong";
    if (description.trim().length < 10) next.description = "Tell us a little more (at least 10 characters)";
    if (photo && photo.size > MAX_PHOTO_BYTES) next.photo = `The photo can be at most ${MAX_PHOTO_BYTES / 1024 / 1024} MB`;
    setFieldErrors(next);
    setError(null);
    if (Object.keys(next).length > 0) return;
    setBusy(true);
    try {
      await supportApi.reportIssue(brand.slug, { orderNumber, email, category, description: description.trim() }, photo);
      setSent(true);
    } catch (e) {
      if (e instanceof ApiError && e.status === 429) setError("Too many attempts. Please wait a minute and try again.");
      else if (e instanceof ApiError && typeof e.body.message === "string") setError(e.body.message);
      else setError("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <Alert severity="success" role="status" sx={{ mt: 3 }}>
        Thank you. We have your report and sent you a confirmation email. A person will look at it and email you the outcome.
      </Alert>
    );
  }

  return (
    <Box component="form" onSubmit={submit} noValidate aria-labelledby="issue-heading" sx={{ mt: 4 }}>
      <Typography variant="h3" component="h3" id="issue-heading" sx={{ fontSize: "1.05rem", mb: 0.5 }}>
        Something wrong with this order?
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 2 }}>
        Tell us what happened. A photo helps if something is damaged, wrong or missing. We will email you whether we can refund, partly refund or replace it.
      </Typography>
      <Stack spacing={2}>
        <TextField select label="What went wrong?" value={category} onChange={(e) => setCategory(e.target.value)} required error={Boolean(fieldErrors.category)} helperText={fieldErrors.category}>
          {ISSUE_CATEGORIES.map((c) => (
            <MenuItem key={c} value={c}>
              {ISSUE_CATEGORY_LABELS[c]}
            </MenuItem>
          ))}
        </TextField>
        <TextField label="Describe the problem" value={description} onChange={(e) => setDescription(e.target.value)} required multiline minRows={3} error={Boolean(fieldErrors.description)} helperText={fieldErrors.description} slotProps={{ htmlInput: { maxLength: 2000 } }} />
        <Box>
          <Button component="label" variant="outlined">
            {photo ? "Change photo" : "Add a photo (optional)"}
            <input hidden type="file" name="photo" accept="image/jpeg,image/png,image/webp" aria-label="Photo of the problem" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
          </Button>
          {photo ? (
            <Typography component="span" sx={{ ml: 1.5 }}>
              {photo.name}
            </Typography>
          ) : null}
          {fieldErrors.photo ? (
            <Typography color="error" role="alert" sx={{ mt: 0.5 }}>
              {fieldErrors.photo}
            </Typography>
          ) : null}
        </Box>
        {error ? (
          <Alert severity="error" role="alert">
            {error}
          </Alert>
        ) : null}
        <Box>
          <Button type="submit" variant="contained" disabled={busy}>
            {busy ? "Sending..." : "Send report"}
          </Button>
        </Box>
      </Stack>
    </Box>
  );
}
