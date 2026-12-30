// IPD AdmissionsTab — split from ipd.tsx (pure move).

import { Group, Select, Stack, Text, Tooltip } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { useHasPermission } from "@medbrains/stores";
import type { AdmissionRow } from "@medbrains/types";
import { P, PATIENT_BASIC_IDENTITY_FIELD_ACCESS_KEYS } from "@medbrains/types";
import { snakeToTitle } from "@medbrains/utils";
import { IconBarcode, IconEye, IconPlus, IconSearch } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import type { Column } from "@/components";
import { DataTable, StatusDot } from "@/components";
import { PrintDocumentIconMenu } from "@/components/Print/PrintDocumentIconMenu";
import { Button, IconButton, Input } from "@/components/ui";
import { statusColor } from "@/lib/status-colors";
import { ipdService } from "@/services/ipd.service";
import { AdmissionPacketModal, type AdmissionPacketTarget } from "./AdmissionPacketModal";
import { AdmissionRiskBadges } from "./admission-risk-badges";

/** Row action buttons: open inpatient chart, Admission Packet (IP#/labels/consents), and print menu. */
export function AdmissionRowActions({
  row,
  onOpenChart,
  onOpenPacket,
}: {
  row: AdmissionRow;
  onOpenChart: (id: string) => void;
  onOpenPacket: (target: AdmissionPacketTarget) => void;
}) {
  return (
    <Group gap="xs" wrap="nowrap">
      <Tooltip label="View details">
        <IconButton onClick={() => onOpenChart(row.id)} aria-label={`Open admission ${row.id}`}>
          <IconEye size={16} />
        </IconButton>
      </Tooltip>
      <Tooltip label="Admission packet, barcodes & consents">
        <IconButton
          onClick={() =>
            onOpenPacket({
              admissionId: row.id,
              admissionNumber: row.admission_number ?? null,
              patientId: row.patient_id,
              patientName: row.patient_name,
              uhid: row.uhid,
              wardName: row.ward_name,
            })
          }
          aria-label={`Admission packet for ${row.admission_number ?? row.id}`}
        >
          <IconBarcode size={16} />
        </IconButton>
      </Tooltip>
      <PrintDocumentIconMenu
        idKind="admission"
        recordId={row.id}
        recordLabel={`admission of ${new Date(row.admitted_at).toLocaleDateString()}`}
      />
    </Group>
  );
}

export function AdmissionsTab() {
  const canCreate = useHasPermission(P.IPD.ADMISSIONS_CREATE);
  const navigate = useNavigate();

  const [page, setPage] = useState(1);
  const [filterStatus, setFilterStatus] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [packetTarget, setPacketTarget] = useState<AdmissionPacketTarget | null>(null);
  const [debouncedSearch] = useDebouncedValue(search.trim(), 300);

  const params: Record<string, string> = { page: String(page), per_page: "20" };
  if (filterStatus) params.status = filterStatus;
  if (debouncedSearch) params.search = debouncedSearch;

  const { data, isLoading } = useQuery({
    queryKey: ["admissions", params],
    queryFn: () => ipdService.listAdmissions(params),
  });

  const columns = [
    {
      key: "admission_number",
      label: "IP no.",
      render: (row: AdmissionRow) => (
        <Text size="sm" ff="monospace">
          {row.admission_number ?? "—"}
        </Text>
      ),
    },
    {
      key: "patient_name",
      label: "Patient",
      fieldAccessKeys: PATIENT_BASIC_IDENTITY_FIELD_ACCESS_KEYS,
      accessor: (row: AdmissionRow) => row.patient_name,
      fieldKind: "name",
      hiddenLabel: "Patient restricted",
      render: (row: AdmissionRow) => (
        <Stack gap={0}>
          <Text size="sm" fw={500}>
            {row.patient_name}
          </Text>
          <Text size="xs" c="dimmed">
            {row.uhid}
          </Text>
          <AdmissionRiskBadges
            isFallRisk={row.is_fall_risk}
            isPressureInjuryRisk={row.is_pressure_injury_risk}
          />
        </Stack>
      ),
    },
    {
      key: "ward_name",
      label: "Ward",
      render: (row: AdmissionRow) => <Text size="sm">{row.ward_name ?? "—"}</Text>,
    },
    {
      key: "status",
      label: "Status",
      render: (row: AdmissionRow) => (
        <StatusDot color={statusColor(row.status) ?? "slate"} label={snakeToTitle(row.status)} />
      ),
    },
    {
      key: "admitted_at",
      label: "Admitted",
      render: (row: AdmissionRow) => (
        <Text size="sm">{new Date(row.admitted_at).toLocaleDateString()}</Text>
      ),
    },
    {
      key: "actions",
      label: "Actions",
      requiredPermissions: [P.IPD.ADMISSIONS_VIEW],
      render: (row: AdmissionRow) => (
        <AdmissionRowActions
          row={row}
          onOpenChart={(id) => navigate(`/ipd/admissions/${id}`)}
          onOpenPacket={setPacketTarget}
        />
      ),
    },
  ] satisfies Column<AdmissionRow>[];

  return (
    <>
      <Group mb="md" justify="space-between">
        <Group gap="sm">
          <Input
            placeholder="IP no. or UHID"
            aria-label="Search admissions by IP number or UHID"
            leftSection={<IconSearch size={16} />}
            value={search}
            onChange={(e) => {
              setSearch(e.currentTarget.value);
              setPage(1);
            }}
            w={220}
          />
          <Select
            placeholder="Status"
            data={[
              { value: "admitted", label: "Admitted" },
              { value: "transferred", label: "Transferred" },
              { value: "discharged", label: "Discharged" },
              { value: "absconded", label: "Absconded" },
              { value: "deceased", label: "Deceased" },
            ]}
            value={filterStatus}
            onChange={setFilterStatus}
            clearable
            w={180}
          />
        </Group>
        {canCreate && (
          <Button
            tone="primary"
            leftSection={<IconPlus size={16} />}
            onClick={() => navigate("/ipd/new")}
          >
            New Admission
          </Button>
        )}
      </Group>

      <DataTable
        columns={columns}
        data={data?.admissions ?? []}
        loading={isLoading}
        page={page}
        totalPages={data ? Math.ceil(data.total / data.per_page) : 1}
        onPageChange={setPage}
        rowKey={(row) => row.id}
        virtualized="auto"
        virtualizeAt={40}
        virtualRowHeight={58}
        tableMaxHeight="calc(100vh - 360px)"
      />
      <AdmissionPacketModal target={packetTarget} onClose={() => setPacketTarget(null)} />
    </>
  );
}
