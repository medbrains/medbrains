import type { LabOrder } from "@medbrains/types";

/** Returns true when a lab order is STAT or Urgent priority. */
export function isUrgentLabOrder(order: Pick<LabOrder, "priority">): boolean {
  const p = order.priority.toLowerCase();
  return p === "stat" || p === "urgent";
}

/** Filters workbench orders down to STAT/Urgent when the quick toggle is active. */
export function filterWorkbenchOrders(
  orders: readonly LabOrder[],
  urgentOnly: boolean,
): LabOrder[] {
  return urgentOnly ? orders.filter(isUrgentLabOrder) : [...orders];
}

/** Steps the selected order id forward or backward through the prioritized queue. */
export function stepSelectedOrderId(
  orders: readonly LabOrder[],
  currentId: string | null,
  delta: 1 | -1,
): string | null {
  if (orders.length === 0) return null;
  const idx = orders.findIndex((o) => o.id === currentId);
  const start = idx === -1 ? 0 : idx;
  const next = Math.max(0, Math.min(orders.length - 1, start + delta));
  return orders[next]?.id ?? null;
}

/** Handles ArrowDown/ArrowUp queue stepping and Enter-to-open inside the lab worklist. */
export function handleLabQueueKeyDown(
  e: { key: string; preventDefault: () => void },
  orders: readonly LabOrder[],
  selectedId: string | null,
  onSelect: (id: string) => void,
  onOpenEntry: (id: string) => void,
) {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    const next = stepSelectedOrderId(orders, selectedId, e.key === "ArrowDown" ? 1 : -1);
    if (next) onSelect(next);
  } else if (e.key === "Enter" && selectedId) {
    e.preventDefault();
    onOpenEntry(selectedId);
  }
}
