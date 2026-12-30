// IPD MarTab — split from ipd.tsx (pure move).

import { Group, Skeleton, Stack, Text, Tooltip } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useHasPermission } from "@medbrains/stores";
import type { MarListRow } from "@medbrains/types";
import { P } from "@medbrains/types";
import { IconAlertTriangle, IconClock } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import {
  NursingShiftBrainPanel,
  type ShiftBrainTask,
} from "@/components/Clinical/NursingShiftBrainPanel";
import { QueryError } from "@/components/QueryError";
import { SignRecordButton } from "@/components/Signatures/SignRecordButton";
import type { BadgeTone } from "@/components/ui";
import { Badge, Button, Table } from "@/components/ui";
import { ipdService } from "@/services/ipd.service";
import { PATIENTS_OWN_LABEL } from "@/utils/buyOutside";

const MAR_STATUS_COLORS: Record<string, BadgeTone> = {
  scheduled: "primary",
  given: "success",
  held: "warning",
  refused: "warning",
  missed: "danger",
  self_administered: "success",
};

/** Single medication administration record row with high-alert witness and signature badges. */
function MarRow({ m }: { m: MarListRow }) {
  return (
    <Table.Tr bg={m.is_high_alert ? "var(--mantine-color-red-light)" : undefined}>
      <Table.Td>
        <Group gap={4}>
          <Text size="sm" fw={500}>
            {m.drug_name}
          </Text>
          {m.is_high_alert && (
            <Tooltip label="High-Alert Medication — requires double-check">
              <Badge tone="danger" size="xs" leftSection={<IconAlertTriangle size={16} />}>
                HIGH ALERT
              </Badge>
            </Tooltip>
          )}
          {m.is_cytotoxic && (
            <Badge tone="danger" size="xs">
              Chemotherapy
            </Badge>
          )}
          {m.patients_own && (
            <Badge tone="neutral" size="xs">
              {PATIENTS_OWN_LABEL}
            </Badge>
          )}
        </Group>
      </Table.Td>
      <Table.Td>
        <Text size="sm">{m.dose}</Text>
      </Table.Td>
      <Table.Td>
        <Text size="sm">{m.route}</Text>
      </Table.Td>
      <Table.Td>
        <Text size="xs">{new Date(m.scheduled_at).toLocaleString()}</Text>
      </Table.Td>
      <Table.Td>
        <Badge tone={MAR_STATUS_COLORS[m.status] ?? "neutral"} size="sm">
          {m.status}
        </Badge>
        {m.is_high_alert && m.status === "given" && !(m.witnessed_by ?? m.double_checked_by) && (
          <Badge tone="warning" size="xs" ml={4}>
            Needs witness
          </Badge>
        )}
      </Table.Td>
      <Table.Td>
        {(m.witnessed_by ?? m.double_checked_by) ? (
          <Badge tone="success" size="xs">
            Verified
          </Badge>
        ) : m.is_high_alert ? (
          <Badge tone="neutral" size="xs">
            Pending
          </Badge>
        ) : null}
      </Table.Td>
      <Table.Td>
        <SignRecordButton
          recordType="medication_administration"
          authorId={m.administered_by}
          recordId={m.id}
          summary={`${m.drug_name} ${m.dose}`}
        />
      </Table.Td>
    </Table.Tr>
  );
}

export function MarTab({ admissionId }: { admissionId: string }) {
  // The tab rides in on ipd.admissions.view; the medication administration record carries its own
  // code. Refused, `data ?? []` renders an empty table that reads as a
  // fact about the patient rather than about the reader.
  const canViewMar = useHasPermission(P.IPD.MAR_LIST);
  const [brainOpen, { toggle: toggleBrain }] = useDisclosure(false);
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["ipd-mar", admissionId],
    queryFn: () => ipdService.listMar(admissionId),
    enabled: canViewMar,
  });

  const rows: MarListRow[] = data ?? [];
  const marTasks: ShiftBrainTask[] = useMemo(
    () =>
      rows.map((m) => {
        const dt = new Date(m.scheduled_at);
        const status: ShiftBrainTask["status"] =
          m.status === "given" || m.status === "self_administered"
            ? "done"
            : m.status === "missed" || (m.status === "scheduled" && dt.getTime() < Date.now())
              ? "overdue"
              : "due";
        return {
          id: m.id,
          hour: Number.isNaN(dt.getHours()) ? 8 : dt.getHours(),
          kind: "mar",
          label: m.drug_name,
          detail: `${m.dose} · ${m.route}`,
          status,
          isHighAlert: m.is_high_alert,
        };
      }),
    [rows],
  );

  if (canViewMar && isLoading) {
    return <Skeleton height={160} aria-label="Loading medication administration record" />;
  }

  if (canViewMar && isError && !data) {
    return (
      <QueryError
        error={error}
        onRetry={() => refetch()}
        title="Could not load medication administration record"
      />
    );
  }

  return (
    <Stack>
      <Group justify="flex-end">
        <Button
          tone="secondary"
          size="xs"
          leftSection={<IconClock size={16} />}
          onClick={toggleBrain}
        >
          {brainOpen ? "Hide Shift Brain" : `Shift Brain & IV Calc (${marTasks.length})`}
        </Button>
      </Group>
      {brainOpen && <NursingShiftBrainPanel marTasks={marTasks} />}
      {canViewMar && isError && (
        <QueryError
          error={error}
          onRetry={() => refetch()}
          title="Could not refresh medication administration record"
        />
      )}
      <Table.ScrollContainer minWidth={720}>
        <Table striped>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Drug</Table.Th>
              <Table.Th>Dose</Table.Th>
              <Table.Th>Route</Table.Th>
              <Table.Th>Scheduled</Table.Th>
              <Table.Th>Status</Table.Th>
              <Table.Th>Double-Check</Table.Th>
              <Table.Th>Signature</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((m) => (
              <MarRow key={m.id} m={m} />
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      {rows.length === 0 && (
        <Text c="dimmed" size="sm">
          {canViewMar
            ? "No medication records yet."
            : "You do not have permission to view this patient's medication administration record. This is not the same as nothing having been given."}
        </Text>
      )}
    </Stack>
  );
}

// ── Admission Prescriptions ──────────────────────────────
