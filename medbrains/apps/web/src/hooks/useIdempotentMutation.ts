import { useCallback, useRef, useState } from "react";

/** Lifecycle states for an idempotent clinical or financial mutation. */
export type ReceiptStatus = "idle" | "submitting" | "settled" | "failed";
/** Structured receipt state exposed by `useIdempotentMutation`. */
export interface IdempotentReceipt<TData = unknown> {
  status: ReceiptStatus;
  idempotencyKey: string;
  settledAt: string | null;
  data: TData | null;
  error: unknown;
}
/** Build an idle receipt for the given UUIDv4 key. */
function idle<TData>(idempotencyKey: string): IdempotentReceipt<TData> {
  return { status: "idle", idempotencyKey, settledAt: null, data: null, error: null };
}
/** Holds one `crypto.randomUUID()` across double-clicks/retries; rotates on success or `reset()`. */
export function useIdempotentMutation<TVariables, TData>(
  mutationFn: (variables: TVariables, idempotencyKey: string) => Promise<TData>,
) {
  const keyRef = useRef(crypto.randomUUID());
  const inFlightRef = useRef<Promise<TData> | null>(null);
  const genRef = useRef(0);
  const fnRef = useRef(mutationFn);
  fnRef.current = mutationFn;
  const [receipt, setReceipt] = useState<IdempotentReceipt<TData>>(() => idle(keyRef.current));
  const execute = useCallback((variables: TVariables): Promise<TData> => {
    if (inFlightRef.current) return inFlightRef.current;
    const [key, gen] = [keyRef.current, genRef.current];
    setReceipt((p) => ({ ...p, status: "submitting", idempotencyKey: key, error: null }));
    const req = fnRef.current(variables, key).then(
      (data) => {
        if (gen !== genRef.current) return data;
        keyRef.current = crypto.randomUUID();
        inFlightRef.current = null;
        setReceipt({
          ...idle<TData>(keyRef.current),
          status: "settled",
          settledAt: new Date().toISOString(),
          data,
        });
        return data;
      },
      (error: unknown) => {
        if (gen === genRef.current) {
          inFlightRef.current = null;
          setReceipt((p) => ({
            ...p,
            status: "failed",
            idempotencyKey: key,
            settledAt: null,
            error,
          }));
        }
        throw error;
      },
    );
    inFlightRef.current = req;
    return req;
  }, []);
  const reset = useCallback(() => {
    genRef.current += 1;
    inFlightRef.current = null;
    keyRef.current = crypto.randomUUID();
    setReceipt(idle(keyRef.current));
  }, []);
  return { ...receipt, execute, reset };
}
