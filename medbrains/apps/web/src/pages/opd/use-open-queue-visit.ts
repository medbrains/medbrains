import { useLocalStorage } from "@mantine/hooks";
import { useAuthStore } from "@medbrains/stores";
import type { QueueEntry } from "@medbrains/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { useClinicalEmit } from "@/components";
import { toast } from "@/components/ui";
import { opdService } from "@/services/opd.service";
import { runOpenVisit, VisitNotOpenableError } from "./open-visit-steps";
import { isStaleRowError } from "./queue-action-error";
import { todayIsoDate } from "./shared";

/** The clinical-event payload every queue transition emits, so workflow steps see one shape. */
export function queueEntryEventPayload(row: QueueEntry) {
  return {
    appointment_id: row.appointment_id,
    department_id: row.department_id,
    doctor_id: row.doctor_id,
    encounter_id: row.encounter_id,
    patient_id: row.patient_id,
    queue_date: row.queue_date,
    queue_entry_id: row.id,
    token_number: row.token_number,
    visit_type: row.visit_type,
  };
}

/**
 * "My patients" for this person, kept in this browser like the menu's Advanced group:
 * on by default for a doctor (whose queue is their own patients), off for everyone else.
 */
export function useMyPatientsOnly() {
  const user = useAuthStore((s) => s.user);
  return useLocalStorage({
    key: `mb-opd-my-patients:${user?.id ?? "anonymous"}`,
    defaultValue: user?.role === "doctor",
    getInitialValueInEffect: false,
  });
}

/** The row's status on the server now, from its day's queue; null when it is not there. */
async function rereadStatus(row: QueueEntry): Promise<string | null> {
  // ponytail: reads the row's whole day (as FinishVisitBar does); add an id filter if days grow large.
  const rows = await opdService.listQueue({ date: row.queue_date });
  return rows.find((r) => r.id === row.id)?.status ?? null;
}

/** The row as the open walk needs it: an earlier day's row is started without the call. */
function openVisitRow(row: QueueEntry) {
  return { status: row.status, isEarlierDay: row.queue_date < todayIsoDate() };
}

/**
 * Opens a queue row's visit. For a token manager a waiting patient is called and
 * started first (the desk's own endpoints, in order, emitting the same events), so
 * the doctor opens them in one click. A refusal stops the walk and says why, with a
 * Try again; nothing is skipped silently, and the queue is re-read either way.
 */
export function useOpenQueueVisit(canManageToken: boolean) {
  const { t } = useTranslation("opd");
  const emit = useClinicalEmit();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const open = useMutation({
    mutationFn: (row: QueueEntry) =>
      runOpenVisit(openVisitRow(row), canManageToken, {
        call: () =>
          opdService.callQueueEntry(row.id).then((r) => {
            emit("opd.queue.called", queueEntryEventPayload(row));
            return r;
          }),
        start: () =>
          opdService.startConsultation(row.id).then((r) => {
            emit("opd.consultation.started", queueEntryEventPayload(row));
            return r;
          }),
        reread: () => rereadStatus(row),
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["opd-queue"] }),
    onSuccess: (_done, row) => navigate(`/opd/encounters/${row.encounter_id}#consultation`),
    onError: (error, row) => {
      const moved = error instanceof VisitNotOpenableError || isStaleRowError(error);
      toast.error(moved ? t("notify.queueRowMoved") : error.message, {
        title: t("notify.openVisitFailed"),
        actions: [
          { label: t("notify.openVisitRetry"), primary: true, onClick: () => open.mutate(row) },
        ],
      });
    },
  });
  return open;
}
