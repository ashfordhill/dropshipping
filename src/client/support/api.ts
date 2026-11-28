import { ApiError } from "../cart/api";

// Slice 10: the storefront's calls for after-purchase support. `brand` is sent so a `?brand=` preview asks for
// the brand it was rendered with; production ignores it (BT-02).

async function parse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    throw new ApiError(response.status, typeof data.error === "string" ? data.error : "error", data);
  }
  return (await response.json()) as T;
}

export const supportApi = {
  /** A multipart form: the fields, plus an optional photo. */
  reportIssue: async (brand: string, fields: { orderNumber: string; email: string; category: string; description: string }, photo: File | null) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    if (photo) form.set("photo", photo);
    return parse<{ id: string; status: "open" }>(await fetch(`/api/support/issue?${new URLSearchParams({ brand })}`, { method: "POST", body: form }));
  },
  contactConfig: async (brand: string, signal?: AbortSignal) => parse<{ siteKey: string | null }>(await fetch(`/api/support/contact/config?${new URLSearchParams({ brand })}`, { signal })),
  sendContact: async (brand: string, body: { name: string; email: string; orderNumber?: string; message: string; turnstileToken?: string }) =>
    parse<{ received: true }>(
      await fetch(`/api/support/contact?${new URLSearchParams({ brand })}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    ),
};
