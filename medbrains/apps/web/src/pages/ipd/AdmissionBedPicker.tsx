import { Group, SimpleGrid, Skeleton, Stack, Text, UnstyledButton } from "@mantine/core";
import type { AvailableBed, WardListRow } from "@medbrains/types";
import { IconBed, IconBuildingHospital } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { QueryError } from "@/components/QueryError";
import { Badge, Button } from "@/components/ui";
import { lookupsService } from "@/services/lookups.service";
import styles from "./admission-desk.module.scss";

/** Filters active wards to the chosen department plus shared wards unless expanded. */
export function filterWardsForDepartment(
  wards: readonly WardListRow[],
  departmentId: string,
  showAllWards: boolean,
): { matched: WardListRow[]; hasDepartmentSpecific: boolean } {
  const active = wards.filter((w) => w.is_active);
  if (!departmentId || showAllWards) return { matched: active, hasDepartmentSpecific: false };
  const deptOnly = active.filter((w) => w.department_id === departmentId);
  const shared = active.filter((w) => !w.department_id);
  return {
    matched: deptOnly.length > 0 ? [...deptOnly, ...shared] : active,
    hasDepartmentSpecific: deptOnly.length > 0,
  };
}

/** Visual grid of clickable ward cards showing department link and live vacant/total counts. */
function WardCardGrid(p: {
  wards: readonly WardListRow[];
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  wardId: string;
  onSelectWard: (wardId: string, departmentId: string | null) => void;
}) {
  if (p.error)
    return <QueryError error={p.error} onRetry={p.onRetry} title="Could not load wards" />;
  if (p.isLoading) return <Skeleton height={48} aria-label="Loading wards" />;
  return (
    <SimpleGrid cols={{ base: 1, sm: 2, md: 3 }} spacing="xs">
      {p.wards.map((ward) => (
        <UnstyledButton
          key={ward.id}
          type="button"
          className={styles.wardPill}
          data-selected={ward.id === p.wardId}
          aria-pressed={ward.id === p.wardId}
          onClick={() => p.onSelectWard(ward.id, ward.department_id)}
        >
          <Stack gap={0} miw={0}>
            <Text size="sm" fw={600} truncate>
              {ward.name}
            </Text>
            <Text
              size="xs"
              c="dimmed"
              truncate
            >{`${ward.department_name ?? "Shared"} · ${ward.ward_type}`}</Text>
          </Stack>
          <Badge
            size="xs"
            tone={ward.vacant_beds > 0 ? "success" : "warning"}
          >{`${ward.vacant_beds}/${ward.total_beds}`}</Badge>
        </UnstyledButton>
      ))}
    </SimpleGrid>
  );
}

/** Visual grid of clickable vacant clean bed tiles with room number and isolation badges. */
function BedTileGrid(p: {
  beds: readonly AvailableBed[];
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
  wardId: string;
  bedId: string;
  onPickBed: (bed: AvailableBed) => void;
}) {
  if (p.error)
    return <QueryError error={p.error} onRetry={p.onRetry} title="Could not load available beds" />;
  if (p.isLoading) return <Skeleton height={64} aria-label="Loading available beds" />;
  if (p.beds.length === 0) {
    return (
      <Text size="xs" c="dimmed">
        {p.wardId ? "No vacant clean beds in this ward." : "Select a ward above to browse beds."}
      </Text>
    );
  }
  return (
    <SimpleGrid cols={{ base: 2, sm: 3, md: 4 }} spacing="xs">
      {p.beds.slice(0, 16).map((bed) => (
        <UnstyledButton
          key={bed.bed_id}
          type="button"
          className={styles.bedTile}
          data-selected={bed.bed_id === p.bedId}
          aria-pressed={bed.bed_id === p.bedId}
          onClick={() => p.onPickBed(bed)}
        >
          <Group justify="space-between" gap={4} wrap="nowrap">
            <Group gap={4} wrap="nowrap">
              <IconBed size={16} aria-hidden />
              <Text size="sm" fw={700} ff="monospace">
                {bed.bed_number}
              </Text>
            </Group>
            {bed.is_isolation && (
              <Badge size="xs" tone="warning">
                Iso
              </Badge>
            )}
          </Group>
          <Text size="xs" c="dimmed" truncate>
            {`${bed.ward_name ?? "Unassigned"}${bed.room_number ? ` · Rm ${bed.room_number}` : ""}`}
          </Text>
        </UnstyledButton>
      ))}
    </SimpleGrid>
  );
}

/** Interconnected Department -> Visual Ward Cards -> Visual Bed Tiles picker for IPD Admission. */
export function AdmissionBedPicker(p: {
  departmentId: string;
  wardId: string;
  bedId: string;
  onSelectWard: (wardId: string, departmentId: string | null) => void;
  onSelectBed: (bed: { bedId: string; wardId: string | null; departmentId: string | null }) => void;
}) {
  const [showAllWards, setShowAllWards] = useState(false);
  const wardsQuery = useQuery({
    queryKey: ["wards-list"],
    queryFn: () => lookupsService.listWards(),
    staleTime: 60_000,
  });
  const bedsQuery = useQuery({
    queryKey: ["available-beds", p.wardId || "all"],
    queryFn: () => lookupsService.listAvailableBeds(p.wardId ? { ward_id: p.wardId } : undefined),
    staleTime: 30_000,
  });

  const wardsList = useMemo(() => (wardsQuery.data ? wardsQuery.data : []), [wardsQuery.data]);
  const wardById = useMemo(() => new Map(wardsList.map((w) => [w.id, w])), [wardsList]);
  const { matched: visibleWards, hasDepartmentSpecific } = useMemo(
    () => filterWardsForDepartment(wardsList, p.departmentId, showAllWards),
    [wardsList, p.departmentId, showAllWards],
  );
  const bedsList = bedsQuery.data ? bedsQuery.data : [];

  /** Propagates a clicked bed tile together with its linked ward and department back to the form. */
  const pickBed = (bed: AvailableBed) => {
    const linkedWard = bed.ward_id ? wardById.get(bed.ward_id) : undefined;
    p.onSelectBed({
      bedId: bed.bed_id,
      wardId: bed.ward_id,
      departmentId: linkedWard?.department_id ?? null,
    });
  };

  return (
    <Stack gap="xs">
      <Group justify="space-between" align="center" wrap="wrap" gap="xs">
        <Group gap={6}>
          <IconBuildingHospital size={16} aria-hidden />
          <Text size="sm" fw={600}>
            Quick visual ward &amp; bed picker
          </Text>
          {hasDepartmentSpecific && !showAllWards && (
            <Badge size="xs" tone="primary">
              Filtered by department
            </Badge>
          )}
        </Group>
        {p.departmentId && (
          <Button size="compact-xs" tone="ghost" onClick={() => setShowAllWards((v) => !v)}>
            {showAllWards ? "Show department wards" : "Show all hospital wards"}
          </Button>
        )}
      </Group>
      <WardCardGrid
        wards={visibleWards}
        isLoading={wardsQuery.isLoading}
        error={wardsQuery.isError ? wardsQuery.error : null}
        onRetry={() => void wardsQuery.refetch()}
        wardId={p.wardId}
        onSelectWard={p.onSelectWard}
      />
      <BedTileGrid
        beds={bedsList}
        isLoading={bedsQuery.isLoading}
        error={bedsQuery.isError ? bedsQuery.error : null}
        onRetry={() => void bedsQuery.refetch()}
        wardId={p.wardId}
        bedId={p.bedId}
        onPickBed={pickBed}
      />
    </Stack>
  );
}
