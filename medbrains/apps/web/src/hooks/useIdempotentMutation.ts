import { useCallback, useRef, useState } from "react";

/** Lifecycle states for an idempotent clinical or financial mutation. */
export type ReceiptStatus = "idle" | "submitting" | "settled" | "failed";

/** Structured receipt state exposed by `useIdempotentMutation`. */
export interface IdempotentReceipt<TData = unknown> {
  status: ReceiptStatus;
  idempotencyKey: string;
  settledKey: string | null;
  settledAt: string | null;
  data: TData | null;
  error: unknown;
}

/** Build an idle receipt bound to a UUIDv4 idempotency key. */
function makeReceipt<TData>(
  idempotencyKey: string,
  extra?: Partial<IdempotentReceipt<TData>>,
): IdempotentReceipt<TData> {
  return {
    status: "idle",
    idempotencyKey,
    settledKey: null,
    settledAt: null,
    data: null,
    error: null,
    ...extra,
  };
}

/** Holds one `crypto.randomUUID()` across double-clicks/retries; rotates on success or `reset()`. */
export function useIdempotentMutation<TVariables, TData>(
  mutationFn: (variables: TVariables, idempotencyKey: string) => Promise<TData>,
) {
  const keyRef = useRef(crypto.randomUUID());
  const inFlightRef = useRef<Promise<TData> | null>(null);
  const fnRef = useRef(mutationFn);
  fnRef.current = mutationFn;
  const [receipt, setReceipt] = useState<IdempotentReceipt<TData>>(() =>
    makeReceipt(keyRef.current),
  );

  const execute = useCallback((variables: TVariables): Promise<TData> => {
    if (inFlightRef.current) return inFlightRef.current;
    const key = keyRef.current;
    setReceipt((p) => ({ ...p, status: "submitting", idempotencyKey: key, error: null }));
    const req = fnRef.current(variables, key).then(
      (data) => {
        keyRef.current = crypto.randomUUID();
        inFlightRef.current = null;
        const settledAt = new Date().toISOString();
        setReceipt(
          makeReceipt(keyRef.current, { status: "settled", settledKey: key, settledAt, data }),
        );
        return data;
      },
      (error: unknown) => {
        inFlightRef.current = null;
        setReceipt((p) => ({
          ...p,
          status: "failed",
          idempotencyKey: key,
          settledAt: null,
          error,
        }));
        throw error;
      },
    );
    inFlightRef.current = req;
    return req;
  }, []);

  const reset = useCallback(() => {
    inFlightRef.current = null;
    keyRef.current = crypto.randomUUID();
    setReceipt(makeReceipt(keyRef.current));
  }, []);

  return { ...receipt, execute, reset };
}
