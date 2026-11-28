import { z } from "zod";

// Slice 11: under the page's content security policy (no 'unsafe-eval'), Zod 4 would test whether it may
// compile validators with `new Function`. The test is caught, but the browser still reports it as a policy
// violation. Turning the compiler off skips the test; validation is unchanged, only a little slower.
z.config({ jitless: true });
