import { Group, List, Stack, Text, Title } from "@mantine/core";
import { useDisclosure, useHotkeys } from "@mantine/hooks";
import { useAuthStore, useHasAllPermissions, useHasAnyPermission } from "@medbrains/stores";
import type { Encounter, QueueEntry } from "@medbrains/types";
import { P } from "@medbrains/types";
import { IconCheck } from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { Column } from "@/components";
import { DataTable } from "@/components";
import { QueryError } from "@/components/QueryError";
import { Alert, Badge, Button, Modal, Tooltip, toast } from "@/components/ui";
import { opdService } from "@/services/opd.service";
import { finishableQueueRow, finishVisitWarnings } from "../opd-queue-actions";
import { isStaleRowError } from "./queue-action-error";

type VisitRef = Pick<Encounter, "id" | "encounter_date">;

interface FinishVisitBarProps {
  encounter: VisitRef;
  onFinished: () => void;
}

/** The visit's completable queue row and pre-finish warnings; the reads are the page's own (cache hits). */
function useFinishVisitData(encounter: VisitRef) {
  const canFinish = useHasAllPermissions([P.OPD.TOKEN_MANAGE, P.OPD.QUEUE_LIST]);
  const canReadDiagnoses = useHasAnyPermission([
    P.OPD.DIAGNOSES_LIST,
    P.OPD.DIAGNOSES_CREATE,
    P.OPD.DIAGNOSES_UPDATE,
  ]);
  const userId = useAuthStore((s) => s.user?.id);
  // ponytail: reads the visit's day to find its row; add an encounter_id filter if days grow large.
  const queue = useQuery({
    queryKey: ["opd-queue", "visit", encounter.id, encounter.encounter_date],
    queryFn: () => opdService.listQueue({ date: encounter.encounter_date }),
    enabled: canFinish,
  });
  const diagnoses = useQuery({
    queryKey: ["diagnoses", encounter.id],
    queryFn: () => opdService.listDiagnoses(encounter.id),
    enabled: canReadDiagnoses,
  });
  const prescriptions = useQuery({
    queryKey: ["prescriptions", encounter.id],
    queryFn: () => opdService.listPrescriptions(encounter.id),
  });
  const row = queue.data ? finishableQueueRow(queue.data, encounter.id, userId) : null;
  const warnings = finishVisitWarnings(diagnoses.data, prescriptions.data);
  return { canFinish, queue, row, warnings };
}

/**
 * "Finish visit" in the visit's header (99 of 99 stayed open when it meant a trip
 * back to the queue), shown when the server would accept it; warnings never block.
 */
export function FinishVisitBar({ encounter, onFinished }: FinishVisitBarProps) {
  const { t } = useTranslation("opd");
  const queryClient = useQueryClient();
  const [checkOpened, check] = useDisclosure(false);
  const { canFinish, queue, row, warnings } = useFinishVisitData(encounter);
  // Ctrl/Cmd+Enter, even inside a note, always asks first: a keystroke must
  // never finish a visit on its own.
  useHotkeys(row ? [["mod+Enter", check.open]] : [], [], true);
  const finish = useMutation({
    mutationFn: (entry: QueueEntry) => opdService.completeQueueEntry(entry.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["opd-queue"] });
      void queryClient.invalidateQueries({ queryKey: ["opd-encounter", encounter.id] });
      toast.success("Visit finished");
      onFinished();
    },
  });
  if (!canFinish) return null;
  if (queue.isError) return <QueryError error={queue.error} onRetry={() => void queue.refetch()} />;
  if (!row) return null;
  const error =
    finish.error &&
    (isStaleRowError(finish.error) ? t("notify.queueRowMoved") : finish.error.message);
  /** Completes the row; the button when nothing needs a warning, else "Finish anyway". */
  const finishNow = () => finish.mutate(row);
  return (
    <Group gap="xs" wrap="nowrap">
      {error && <Alert tone="danger">{error}</Alert>}
      <Tooltip label="Ctrl+Enter">
        <Button
          tone="primary"
          size="sm"
          leftSection={<IconCheck size={16} />}
          loading={finish.isPending}
          aria-keyshortcuts="Control+Enter Meta+Enter"
          onClick={warnings.length > 0 ? check.open : finishNow}
        >
          Finish visit
        </Button>
      </Tooltip>
      <FinishCheck
        opened={checkOpened}
        onClose={check.close}
        onFinish={finishNow}
        pending={finish.isPending}
        warnings={warnings}
        error={error || null}
      />
    </Group>
  );
}

interface FinishCheckProps {
  opened: boolean;
  onClose: () => void;
  onFinish: () => void;
  pending: boolean;
  warnings: readonly string[];
  error: string | null;
}

/** "Finish this visit?": the warnings if any, else a plain confirm (reached by Ctrl+Enter). */
function FinishCheck(props: FinishCheckProps) {
  const hasWarnings = props.warnings.length > 0;
  return (
    <Modal
      opened={props.opened}
      onClose={props.onClose}
      title="Finish this visit?"
      size="sm"
      primaryAction={{
        label: hasWarnings ? "Finish anyway" : "Finish visit",
        onClick: props.onFinish,
        loading: props.pending,
      }}
      secondaryAction={{ label: "Cancel", onClick: props.onClose }}
    >
      {hasWarnings ? (
        <List size="sm">
          {props.warnings.map((w) => (
            <List.Item key={w}>{w}</List.Item>
          ))}
        </List>
      ) : (
        <Text size="sm">Nothing is missing. The visit will close and leave the queue.</Text>
      )}
      {props.error && <Alert tone="danger">{props.error}</Alert>}
    </Modal>
  );
}

const DATE_COLUMN: Column<QueueEntry> = {
  key: "queue_date",
  label: "Date",
  render: (row) => <Text size="sm">{row.queue_date}</Text>,
};

/**
 * Still-open visits from before today, oldest first, in the queue's scope and
 * with its row actions; a failed read shows retry, never "none".
 */
export function EarlierOpenVisits(props: {
  columns: Column<QueueEntry>[];
  queueParams: Record<string, string>;
}) {
  const { department_id, doctor_id, include_unassigned } = props.queueParams;
  const params = {
    earlier_open: "true",
    ...(department_id && { department_id }),
    ...(doctor_id && { doctor_id }),
    ...(include_unassigned && { include_unassigned }),
  };
  const query = useQuery({
    queryKey: ["opd-queue", "earlier-open", params],
    queryFn: () => opdService.listQueue(params),
  });
  return (
    <Stack gap="xs" mt="lg" data-testid="earlier-open-visits">
      <Group gap="xs">
        <Title order={4}>Open from earlier days</Title>
        {query.data && <Badge tone="accent">{query.data.length}</Badge>}
      </Group>
      <DataTable
        columns={[DATE_COLUMN, ...props.columns]}
        data={query.isSuccess ? query.data : []}
        loading={query.isLoading}
        error={query.error}
        onRetry={() => void query.refetch()}
        emptyTitle="No open visits from earlier days"
        rowKey={(row) => row.id}
        rowTestId={(row) => `row-earlier-${row.uhid ?? row.id}`}
      />
    </Stack>
  );
}
