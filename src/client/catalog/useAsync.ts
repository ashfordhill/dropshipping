import { useEffect, useState } from "react";
import { NotFoundError } from "./api";

export type AsyncState<T> =
  | { status: "loading" }
  | { status: "ok"; data: T }
  | { status: "notfound" }
  | { status: "error" };

/** Runs `load` when `key` changes and ignores results that arrive after the page moved on. */
export function useAsync<T>(key: string | null, load: (signal: AbortSignal) => Promise<T>): AsyncState<T> {
  const [state, setState] = useState<{ key: string | null; value: AsyncState<T> }>({ key: null, value: { status: "loading" } });

  useEffect(() => {
    if (key === null) return;
    const controller = new AbortController();
    load(controller.signal).then(
      (data) => setState({ key, value: { status: "ok", data } }),
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ key, value: error instanceof NotFoundError ? { status: "notfound" } : { status: "error" } });
      },
    );
    return () => controller.abort();
    // `load` is recreated every render; the key identifies the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Until the request for the current key finishes, show loading rather than stale data.
  return state.key === key ? state.value : { status: "loading" };
}
