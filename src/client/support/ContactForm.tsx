import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useBrand } from "../brand/BrandContext";
import { ApiError } from "../cart/api";
import { supportApi } from "./api";

// Slice 10: the contact form on the Contact page. A Cloudflare Turnstile challenge protects it: the widget gives
// a token and the Worker checks it before it accepts the message. With no site key (local and test runs
// only) there is no widget. The Turnstile script is loaded only here, when this form is on screen.

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface TurnstileApi {
  render(element: HTMLElement, options: { sitekey: string; callback: (token: string) => void; "expired-callback": () => void; "error-callback": () => void }): string;
  reset(widgetId?: string): void;
  remove(widgetId?: string): void;
}
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

function loadTurnstile(): Promise<TurnstileApi> {
  return new Promise((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    let script = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT}"]`);
    if (!script) {
      script = document.createElement("script");
      script.src = SCRIPT;
      script.async = true;
      document.head.appendChild(script);
    }
    script.addEventListener("load", () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile missing"))));
    script.addEventListener("error", () => reject(new Error("turnstile blocked")));
  });
}

export function ContactForm() {
  const brand = useBrand();
  const [siteKey, setSiteKey] = useState<string | null | undefined>(undefined);
  const [token, setToken] = useState("");
  const [widgetProblem, setWidgetProblem] = useState(false);
  const widget = useRef<HTMLDivElement | null>(null);
  const widgetId = useRef<string | undefined>(undefined);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    supportApi
      .contactConfig(brand.slug, controller.signal)
      .then((c) => setSiteKey(c.siteKey))
      .catch(() => setSiteKey(null));
    return () => controller.abort();
  }, [brand.slug]);

  useEffect(() => {
    if (!siteKey || !widget.current) return;
    let gone = false;
    loadTurnstile()
      .then((turnstile) => {
        if (gone || !widget.current) return;
        widgetId.current = turnstile.render(widget.current, { sitekey: siteKey, callback: setToken, "expired-callback": () => setToken(""), "error-callback": () => setWidgetProblem(true) });
      })
      .catch(() => setWidgetProblem(true));
    return () => {
      gone = true;
      if (widgetId.current) window.turnstile?.remove(widgetId.current);
    };
  }, [siteKey]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const email = String(form.get("email") ?? "").trim();
    const orderNumber = String(form.get("orderNumber") ?? "").trim();
    const message = String(form.get("message") ?? "").trim();
    const next: Record<string, string> = {};
    if (!name) next.name = "Enter your name";
    if (!/^\S+@\S+\.\S+$/.test(email)) next.email = "Enter a valid email address";
    if (message.length < 10) next.message = "Tell us a little more (at least 10 characters)";
    setFieldErrors(next);
    setError(null);
    if (Object.keys(next).length > 0) return;
    if (siteKey && !token) {
      setError("Please complete the check below before you send.");
      return;
    }
    setBusy(true);
    try {
      await supportApi.sendContact(brand.slug, { name, email, message, ...(orderNumber ? { orderNumber } : {}), ...(token ? { turnstileToken: token } : {}) });
      setSent(true);
    } catch (e) {
      if (e instanceof ApiError && e.status === 429) setError("Too many attempts. Please wait a minute and try again.");
      else if (e instanceof ApiError && typeof e.body.message === "string") setError(e.body.message);
      else setError("Something went wrong. Please try again.");
      // A challenge token works once.
      if (widgetId.current) window.turnstile?.reset(widgetId.current);
      setToken("");
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <Alert severity="success" role="status" sx={{ mt: 3 }}>
        Thank you. We have your message and will reply by email.
      </Alert>
    );
  }

  return (
    <Box component="form" onSubmit={submit} noValidate aria-labelledby="contact-form-heading" sx={{ mt: 4 }}>
      <Typography variant="h2" component="h2" id="contact-form-heading" sx={{ fontSize: "1.25rem", mb: 2 }}>
        Send us a message
      </Typography>
      <Stack spacing={2}>
        <TextField name="name" label="Your name" required autoComplete="name" error={Boolean(fieldErrors.name)} helperText={fieldErrors.name} />
        <TextField name="email" type="email" label="Email" required autoComplete="email" error={Boolean(fieldErrors.email)} helperText={fieldErrors.email} />
        <TextField name="orderNumber" label="Order number (optional)" autoComplete="off" />
        <TextField name="message" label="Message" required multiline minRows={4} error={Boolean(fieldErrors.message)} helperText={fieldErrors.message} slotProps={{ htmlInput: { maxLength: 3000 } }} />
        {siteKey ? <Box ref={widget} aria-label="Security check" /> : null}
        {widgetProblem ? (
          <Alert severity="warning" role="alert">
            The security check did not load. Turn off any blocker for this page and reload, or email us instead.
          </Alert>
        ) : null}
        {error ? (
          <Alert severity="error" role="alert">
            {error}
          </Alert>
        ) : null}
        <Box>
          <Button type="submit" variant="contained" disabled={busy}>
            {busy ? "Sending..." : "Send message"}
          </Button>
        </Box>
      </Stack>
    </Box>
  );
}
