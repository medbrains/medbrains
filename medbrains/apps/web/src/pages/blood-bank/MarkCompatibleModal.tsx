import { zodResolver } from "@hookform/resolvers/zod";
import { Group, Stack, Text } from "@mantine/core";
import type { BloodComponent, CrossmatchRequest } from "@medbrains/types";
import { bloodGroupLabel } from "@medbrains/types";
import { useQuery } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { PrintDocumentIconMenu } from "@/components/Print/PrintDocumentIconMenu";
import { QueryError } from "@/components/QueryError";
import { Alert, Button, Modal, Select } from "@/components/ui";
import { bloodBankService } from "@/services/bloodBank.service";

interface CrossmatchRowActionsProps {
  row: CrossmatchRequest;
  canCreate: boolean;
  onStartTesting: (id: string) => void;
  onMarkCompatible: (row: CrossmatchRequest) => void;
  onMarkIncompatible: (id: string) => void;
}

/** Row-level action controls for a crossmatch request in the Blood Bank table. */
export function CrossmatchRowActions({
  row,
  canCreate,
  onStartTesting,
  onMarkCompatible,
  onMarkIncompatible,
}: CrossmatchRowActionsProps) {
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

export interface MarkCompatibleModalProps {
  /** Crossmatch request being marked compatible, or null when closed. */
  request: CrossmatchRequest | null;
  opened: boolean;
  onClose: () => void;
  onConfirm: (requestId: string, componentId: string) => void;
  loading: boolean;
}

/** Formats screened blood components matching the requested component type for the picker. */
function buildUnitOptions(req: CrossmatchRequest | null, items: BloodComponent[] | undefined) {
  if (!req || !items) return [];
  return items
    .filter((u) => u.component_type === req.component_type)
    .map((u) => ({
      value: u.id,
      label: `${u.bag_number} · ${bloodGroupLabel(u.blood_group)} ${u.component_type.toUpperCase()} · exp ${u.expiry_at.slice(0, 10)}`,
    }));
}

/** Displays load errors or empty-stock warnings above the compatible blood unit selector. */
function UnitNotice(p: {
  componentType?: string;
  loading: boolean;
  isError: boolean;
  error: unknown;
  hasUnits: boolean;
  onRetry: () => void;
}) {
  if (p.isError) {
    return (
      <QueryError
        error={p.error}
        title="Could not load available blood units"
        onRetry={p.onRetry}
      />
    );
  }
  if (p.loading || p.hasUnits) return null;
  return (
    <Alert tone="warning" title="No matching available units">
      No available {p.componentType?.toUpperCase() ?? "blood"} units are in stock. Screen and
      release a matching component before marking this crossmatch compatible.
    </Alert>
  );
}

/** Prompts for the screened blood unit (`component_id`) so issue verifies the 72h link (#5982). */
export function MarkCompatibleModal({
  request,
  opened,
  onClose,
  onConfirm,
  loading,
}: MarkCompatibleModalProps) {
  const form = useForm<z.infer<typeof markCompatibleSchema>>({
    resolver: zodResolver(markCompatibleSchema),
    defaultValues: { component_id: "" },
  });
  const unitsQ = useQuery({
    queryKey: ["blood-components", "available-for-crossmatch"],
    queryFn: () => bloodBankService.listBloodComponents({ status: "available" }),
    enabled: opened && request !== null,
  });

  const unitOptions = buildUnitOptions(request, unitsQ.data);
  const blocked = unitsQ.isError || unitOptions.length === 0;

  /** Resets the selected blood unit and closes the modal. */
  const handleClose = () => {
    form.reset({ component_id: "" });
    onClose();
  };

  const submitForm = form.handleSubmit(({ component_id }) => {
    if (!request) return;
    onConfirm(request.id, component_id);
    form.reset({ component_id: "" });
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
          <UnitNotice
            componentType={request?.component_type}
            loading={unitsQ.isLoading}
            isError={unitsQ.isError}
            error={unitsQ.error}
            hasUnits={unitOptions.length > 0}
            onRetry={() => void unitsQ.refetch()}
          />
          <Controller
            name="component_id"
            control={form.control}
            render={({ field }) => (
              <Select
                label="Compatible blood unit"
                placeholder={unitsQ.isLoading ? "Loading available units..." : "Select bag"}
                withAsterisk
                searchable
                disabled={unitsQ.isLoading || blocked}
                data={unitOptions}
                value={field.value || null}
                onChange={(val) => field.onChange(val ?? "")}
                error={form.formState.errors.component_id?.message}
              />
            )}
          />
          <Group justify="flex-end" gap="sm">
            <Button tone="secondary" onClick={handleClose} disabled={loading}>
              Cancel
            </Button>
            <Button type="submit" tone="primary" loading={loading} disabled={blocked}>
              Mark compatible
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
