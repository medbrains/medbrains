import { Select } from "@mantine/core";
import type { WardListRow } from "@medbrains/types";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { lookupsService } from "@/services/lookups.service";

interface WardSelectProps {
  value: string;
  onChange: (wardId: string) => void;
  /** Optional clinical department id to prioritize/filter linked wards. */
  departmentId?: string;
  /** Include hospital-wide wards without a dedicated department when departmentId is set. */
  includeSharedWards?: boolean;
  label?: string;
  placeholder?: string;
  required?: boolean;
  size?: string;
  clearable?: boolean;
  error?: string;
}

/** Formats one ward option label with ward type and live vacant/total beds. */
function formatWardOption(ward: WardListRow) {
  return {
    value: ward.id,
    label: `${ward.name} (${ward.ward_type}) · ${ward.vacant_beds}/${ward.total_beds} free`,
  };
}

/** Searchable ward picker with optional department scoping and live bed counts. */
export function WardSelect({
  value,
  onChange,
  departmentId,
  includeSharedWards = true,
  label = "Ward",
  placeholder = "Select ward...",
  required,
  size = "sm",
  clearable = true,
  error,
}: WardSelectProps) {
  const { data: wards = [] } = useQuery({
    queryKey: ["wards-list"],
    queryFn: () => lookupsService.listWards(),
    staleTime: 300_000,
  });

  const options = useMemo(() => {
    const active = wards.filter((w: WardListRow) => w.is_active);
    if (!departmentId) {
      return active.map(formatWardOption);
    }
    const deptWards = active.filter((w) => w.department_id === departmentId);
    const sharedWards = includeSharedWards ? active.filter((w) => !w.department_id) : [];
    const groups: Array<{ group: string; items: ReturnType<typeof formatWardOption>[] }> = [];
    if (deptWards.length > 0) {
      groups.push({ group: "Department wards", items: deptWards.map(formatWardOption) });
    }
    if (sharedWards.length > 0) {
      groups.push({ group: "Shared & general wards", items: sharedWards.map(formatWardOption) });
    }
    return groups.length > 0 ? groups : active.map(formatWardOption);
  }, [wards, departmentId, includeSharedWards]);

  return (
    <Select
      label={label}
      placeholder={placeholder}
      data={options}
      value={value || null}
      onChange={(v) => onChange(v ?? "")}
      searchable
      clearable={clearable}
      required={required}
      size={size}
      error={error}
      nothingFoundMessage="No wards found"
    />
  );
}
