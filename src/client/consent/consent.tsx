import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Link from "@mui/material/Link";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link as RouterLink } from "react-router";

// Slice 11: the consent gate. Nothing optional (analytics, advertising pixels) may run until the visitor says
// yes, and "no" must be as easy as "yes". No tracker exists yet; a later slice wraps one in <ConsentGate> and
// the banner then appears by itself, because the banner shows only while a gate is waiting for an answer.
// The choice is kept in this browser only (localStorage), per brand.

export type ConsentCategory = "analytics" | "marketing";
type Choice = "granted" | "declined";

interface ConsentValue {
  /** The visitor's answer, or null while they have not answered. */
  choice: Choice | null;
  decide(choice: Choice): void;
  /** Gates call this while mounted, so the banner knows an answer is wanted. */
  waiting: number;
  registerGate(): () => void;
}

const ConsentContext = createContext<ConsentValue | null>(null);

export const consentStorageKey = (brandSlug: string) => `consent:${brandSlug}`;

function readChoice(brandSlug: string): Choice | null {
  try {
    const value = window.localStorage.getItem(consentStorageKey(brandSlug));
    return value === "granted" || value === "declined" ? value : null;
  } catch {
    return null; // Storage blocked (some in-app browsers): treat as no answer, so nothing optional runs.
  }
}

export function ConsentProvider({ brandSlug, children }: { brandSlug: string; children: ReactNode }) {
  const [choice, setChoice] = useState<Choice | null>(() => readChoice(brandSlug));
  const [waiting, setWaiting] = useState(0);
  const decide = useCallback(
    (next: Choice) => {
      setChoice(next);
      try {
        window.localStorage.setItem(consentStorageKey(brandSlug), next);
      } catch {
        // Not saved: the answer holds for this page view only.
      }
    },
    [brandSlug],
  );
  const registerGate = useCallback(() => {
    setWaiting((n) => n + 1);
    return () => setWaiting((n) => n - 1);
  }, []);
  const value = useMemo(() => ({ choice, decide, waiting, registerGate }), [choice, decide, waiting, registerGate]);
  return <ConsentContext.Provider value={value}>{children}</ConsentContext.Provider>;
}

function useConsent(): ConsentValue {
  const value = useContext(ConsentContext);
  if (!value) throw new Error("ConsentProvider is missing");
  return value;
}

/** Renders its children only after the visitor has agreed to optional tracking. Wrap every tracker in one. */
export function ConsentGate({ category: _category, children }: { category: ConsentCategory; children: ReactNode }) {
  const { choice, registerGate } = useConsent();
  useEffect(() => registerGate(), [registerGate]);
  return choice === "granted" ? <>{children}</> : null;
}

/** The notice. It stays out of the way (and absent) until a gate is waiting for an answer. */
export function ConsentBanner() {
  const { choice, decide, waiting } = useConsent();
  if (choice !== null || waiting === 0) return null;
  return (
    <Paper
      component="section"
      aria-label="Privacy choices"
      elevation={6}
      sx={{ position: "fixed", insetInline: 0, bottom: 0, zIndex: "snackbar", p: 2, borderRadius: 0, borderTop: 1, borderColor: "divider" }}
    >
      <Stack direction={{ xs: "column", md: "row" }} spacing={2} sx={{ alignItems: { md: "center" }, maxWidth: 1200, mx: "auto" }}>
        <Box sx={{ flex: 1 }}>
          <Typography component="p" sx={{ fontWeight: 700 }}>
            Can we use optional cookies?
          </Typography>
          <Typography component="p" variant="body2">
            We would like to measure how the store is used. Nothing optional runs unless you say yes, and you can say no. See our{" "}
            <Link component={RouterLink} to="/policies/privacy">
              privacy page
            </Link>
            .
          </Typography>
        </Box>
        <Stack direction="row" spacing={1.5}>
          <Button variant="outlined" onClick={() => decide("declined")}>
            No thanks
          </Button>
          <Button variant="outlined" onClick={() => decide("granted")}>
            Yes, that is fine
          </Button>
        </Stack>
      </Stack>
    </Paper>
  );
}
