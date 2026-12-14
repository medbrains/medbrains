import { zodResolver } from "@hookform/resolvers/zod";
import { Group, Stack, Text } from "@mantine/core";
import type { CrossmatchRequest } from "@medbrains/types";
import { bloodGroupLabel } from "@medbrains/types";
import { useQuery } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { PrintDocumentIconMenu } from "@/components/Print/PrintDocumentIconMenu";
import { Alert, Button, Modal, Select } from "@/components/ui";
import { bloodBankService } from "@/services/bloodBank.service";

/** Row-level action controls for a crossmatch request in the Blood Bank table. */
export function CrossmatchRowActions({
  row,
  canCreate,
  onStartTesting,
  onMarkCompatible,
  onMarkIncompatible,
}: {
  row: CrossmatchRequest;
  canCreate: boolean;
  onStartTesting: (id: string) => void;
  onMarkCompatible: (row: CrossmatchRequest) => void;
  onMarkIncompatible: (id: string) => void;
}) {
  return (
    <Group gap={4}>
      {canCreate && row.status === "requested" && (
        <Button tone="secondary" size="compact-xs" onClick={() => onStartTesting(row.id)}>
          Start Testing
        </Button>
      )}
      {canCreate && row.status === "testing" && (
        <>
          <Button tone="secondary" size="compact-xs" onClick={() => onMarkCompatible(row)}>
            Compatible
          </Button>
          <Button tone="subtle-danger" size="compact-xs" onClick={() => onMarkIncompatible(row.id)}>
            Incompatible
          </Button>
        </>
      )}
      <PrintDocumentIconMenu
        idKind="crossmatch_request"
        recordId={row.id}
        recordLabel={`crossmatch request ${bloodGroupLabel(row.blood_group)} ${row.component_type}`}
      />
    </Group>
  );
}

const markCompatibleSchema = z.object({
  component_id: z.string().min(1, "Select the compatible blood unit"),
});

type MarkCompatibleValues = z.infer<typeof markCompatibleSchema>;

export interface MarkCompatibleModalProps {
  /** Crossmatch request being marked compatible, or null when closed. */
  request: CrossmatchRequest | null;
  opened: boolean;
  onClose: () => void;
  onConfirm: (requestId: string, componentId: string) => void;
  loading: boolean;
}

/**
 * Prompts the technician to pick the screened blood unit (`component_id`) that
 * tested compatible so bedside transfusion issue can verify the 72h link (#5982).
 */
export function MarkCompatibleModal({
  request,
  opened,
  onClose,
  onConfirm,
  loading,
}: MarkCompatibleModalProps) {
  const {
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<MarkCompatibleValues>({
    resolver: zodResolver(markCompatibleSchema),
    defaultValues: { component_id: "" },
  });

  const { data: components = [], isLoading: componentsLoading } = useQuery({
    queryKey: ["blood-components", "available-for-crossmatch"],
    queryFn: () => bloodBankService.listBloodComponents({ status: "available" }),
    enabled: opened && request !== null,
  });

  const unitOptions = (
    request ? components.filter((u) => u.component_type === request.component_type) : []
  ).map((u) => ({
    value: u.id,
    label: `${u.bag_number} · ${bloodGroupLabel(u.blood_group)} ${u.component_type.toUpperCase()} · exp ${u.expiry_at.slice(0, 10)}`,
  }));

  const handleClose = () => {
    reset({ component_id: "" });
    onClose();
  };

  const submitForm = handleSubmit(({ component_id }) => {
    if (!request) return;
    onConfirm(request.id, component_id);
    reset({ component_id: "" });
  });

  return (
    <Modal opened={opened} onClose={handleClose} title="Link compatible blood unit" size="md">
      <form onSubmit={submitForm} noValidate>
        <Stack gap="md">
          {request && (
            <Text size="sm" c="dimmed">
              Patient group {bloodGroupLabel(request.blood_group)} · requested{" "}
              {request.component_type.toUpperCase()}. Choose the screened bag tested in this
              crossmatch so issue can verify the 72-hour sample window.
            </Text>
          )}
          {!componentsLoading && unitOptions.length === 0 && (
            <Alert tone="warning" title="No matching available units">
              No available {request?.component_type.toUpperCase() ?? "blood"} units are in stock.
              Screen and release a matching component before marking this crossmatch compatible.
            </Alert>
          )}
          <Controller
            name="component_id"
            control={control}
            render={({ field }) => (
              <Select
                label="Compatible blood unit"
                placeholder={componentsLoading ? "Loading available units..." : "Select bag"}
                withAsterisk
                searchable
                disabled={componentsLoading || unitOptions.length === 0}
                data={unitOptions}
                value={field.value || null}
                onChange={(val) => field.onChange(val ?? "")}
                error={errors.component_id?.message}
              />
            )}
          />
          <Group justify="flex-end" gap="sm">
            <Button tone="secondary" onClick={handleClose} disabled={loading}>
              Cancel
            </Button>
            <Button
              type="submit"
              tone="primary"
              loading={loading}
              disabled={unitOptions.length === 0}
            >
              Mark compatible
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
