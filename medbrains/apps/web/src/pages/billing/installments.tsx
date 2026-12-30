// Billing InstallmentsTab — EMI/installment payment management.

import { Group, NumberInput, Stack, Text, Textarea, TextInput, Tooltip } from "@mantine/core";
import { useHasPermission } from "@medbrains/stores";
import type {
  CreateInstallmentRequest,
  PaymentInstallment,
  PaymentInstallmentItem,
} from "@medbrains/types";
import { P } from "@medbrains/types";
import { IconCheck, IconEye, IconForbid, IconPlus } from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { DataTable } from "@/components";
import { Badge, Button, IconButton, Modal, toast } from "@/components/ui";
import type { BadgeTone } from "@/components/ui/Badge";
import { billingService } from "@/services/billing.service";
import { normalizeInstallment } from "./billing-tab-helpers";
import { InstallmentPayModal } from "./installment-pay-modal";
import { money } from "./shared";

const INSTALLMENT_DEFAULTS: CreateInstallmentRequest = {
  invoice_id: "",
  installment_count: 3,
  frequency: "monthly",
  interest_rate: 0,
  penalty_rate: 0,
  notes: "",
};

const statusTone = (s: string): BadgeTone => {
  if (s === "active") return "info";
  if (s === "completed" || s === "paid") return "success";
  if (s === "defaulted" || s === "overdue") return "danger";
  if (s === "pending") return "warning";
  return "neutral";
};

export function InstallmentsTab() {
  const canCreate = useHasPermission(P.BILLING.INVOICES_UPDATE);
  const canPay = useHasPermission(P.BILLING.PAYMENTS_CREATE);
  const queryClient = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [viewId, setViewId] = useState<string | null>(null);

  const { data: plans = [], isLoading } = useQuery({
    queryKey: ["billing", "installments"],
    queryFn: () => billingService.listInstallments(),
  });

  const { data: viewPlan, isLoading: viewLoading } = useQuery({
    queryKey: ["billing", "installments", viewId],
    queryFn: () => billingService.getInstallment(viewId ?? ""),
    enabled: !!viewId,
  });

  const createForm = useForm<CreateInstallmentRequest>({ defaultValues: INSTALLMENT_DEFAULTS });

  const createMutation = useMutation({
    mutationFn: (d: CreateInstallmentRequest) =>
      billingService.createInstallment(normalizeInstallment(d)),
    onSuccess: () => {
      refreshPlans();
      setShowCreate(false);
      createForm.reset();
      toast.success("Installment plan created");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const [payTarget, setPayTarget] = useState<{
    installmentId: string;
    itemId: string;
    amount: number;
  } | null>(null);
  /** Invalidates the installments list query after a plan mutation. */
  const refreshPlans = () =>
    void queryClient.invalidateQueries({ queryKey: ["billing", "installments"] });

  const waiveMutation = useMutation({
    mutationFn: ({ installmentId, itemId }: { installmentId: string; itemId: string }) =>
      billingService.waiveInstallmentItem(installmentId, itemId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["billing", "installments"] });
      if (viewId)
        void queryClient.invalidateQueries({ queryKey: ["billing", "installments", viewId] });
      toast.success("Installment waived");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const columns = [
    {
      key: "invoice_id",
      label: "Invoice",
      render: (row: PaymentInstallment) => (
        <Text size="sm" style={{ fontFamily: "monospace" }}>
          {row.invoice_id.slice(0, 8)}...
        </Text>
      ),
    },
    {
      key: "total_amount",
      label: "Total",
      render: (row: PaymentInstallment) => money(row.total_amount),
    },
    {
      key: "installment_count",
      label: "EMIs",
      render: (row: PaymentInstallment) =>
        `${row.installment_count} × ${money(row.installment_amount)}`,
    },
    { key: "frequency", label: "Freq", render: (row: PaymentInstallment) => row.frequency },
    {
      key: "status",
      label: "Status",
      render: (row: PaymentInstallment) => (
        <Badge tone={statusTone(row.status)}>{row.status}</Badge>
      ),
    },
    {
      key: "pending_count",
      label: "Pending",
      render: (row: PaymentInstallment) => `${row.pending_count ?? 0}`,
    },
    {
      key: "_actions",
      label: "",
      render: (row: PaymentInstallment) => (
        <Tooltip label="View schedule">
          <IconButton size="sm" aria-label="View schedule" onClick={() => setViewId(row.id)}>
            <IconEye size={14} />
          </IconButton>
        </Tooltip>
      ),
    },
  ];

  const itemColumns = [
    {
      key: "installment_number",
      label: "#",
      render: (row: PaymentInstallmentItem) => `${row.installment_number}`,
    },
    { key: "due_date", label: "Due Date", render: (row: PaymentInstallmentItem) => row.due_date },
    {
      key: "amount",
      label: "Amount",
      render: (row: PaymentInstallmentItem) => money(row.amount),
    },
    {
      key: "penalty_amount",
      label: "Penalty",
      render: (row: PaymentInstallmentItem) =>
        Number(row.penalty_amount) > 0 ? money(row.penalty_amount) : "—",
    },
    {
      key: "status",
      label: "Status",
      render: (row: PaymentInstallmentItem) => (
        <Badge tone={statusTone(row.status)}>{row.status}</Badge>
      ),
    },
    {
      key: "_actions",
      label: "",
      render: (row: PaymentInstallmentItem) =>
        (row.status === "pending" || row.status === "overdue") && viewId ? (
          <Group gap={4}>
            {canPay && (
              <Tooltip label="Take payment">
                <IconButton
                  size="sm"
                  tone="success"
                  aria-label="Take payment"
                  onClick={() =>
                    setPayTarget({
                      installmentId: viewId,
                      itemId: row.id,
                      amount: Number(row.amount) + Number(row.penalty_amount),
                    })
                  }
                >
                  <IconCheck size={14} />
                </IconButton>
              </Tooltip>
            )}
            {canCreate && (
              <Tooltip label="Waive">
                <IconButton
                  size="sm"
                  tone="danger"
                  aria-label="Waive"
                  onClick={() => waiveMutation.mutate({ installmentId: viewId, itemId: row.id })}
                >
                  <IconForbid size={14} />
                </IconButton>
              </Tooltip>
            )}
          </Group>
        ) : null,
    },
  ];

  return (
    <Stack gap="md">
      <Group justify="flex-end">
        {canCreate && (
          <Button leftSection={<IconPlus size={14} />} onClick={() => setShowCreate(true)}>
            Create Installment Plan
          </Button>
        )}
      </Group>

      <DataTable
        columns={columns}
        data={plans}
        loading={isLoading}
        rowKey={(row) => row.id}
        searchable
        searchPlaceholder="Search by invoice"
      />

      <Modal
        opened={showCreate}
        onClose={() => setShowCreate(false)}
        title="Create Installment Plan"
        size="sm"
      >
        <Stack component="form" onSubmit={createForm.handleSubmit((d) => createMutation.mutate(d))}>
          <TextInput
            label="Invoice ID"
            required
            error={createForm.formState.errors.invoice_id?.message}
            {...createForm.register("invoice_id")}
          />
          <Controller
            control={createForm.control}
            name="installment_count"
            render={({ field }) => (
              <NumberInput label="Number of EMIs" required min={2} max={60} {...field} />
            )}
          />
          <Controller
            control={createForm.control}
            name="interest_rate"
            render={({ field }) => (
              <NumberInput label="Interest Rate %" min={0} max={100} decimalScale={2} {...field} />
            )}
          />
          <Controller
            control={createForm.control}
            name="penalty_rate"
            render={({ field }) => (
              <NumberInput label="Penalty Rate %" min={0} max={100} decimalScale={2} {...field} />
            )}
          />
          <Textarea label="Notes" {...createForm.register("notes")} />
          <Button type="submit" loading={createMutation.isPending}>
            Create Plan
          </Button>
        </Stack>
      </Modal>

      <Modal
        opened={!!viewId}
        onClose={() => setViewId(null)}
        title="Installment Schedule"
        fullScreen
      >
        {viewLoading ? (
          <Text size="sm" c="dimmed">
            Loading...
          </Text>
        ) : viewPlan ? (
          <Stack gap="md">
            <Group gap="xl">
              <div>
                <Text size="xs" c="dimmed">
                  Total
                </Text>
                <Text fw={600}>{money(viewPlan.total_amount)}</Text>
              </div>
              <div>
                <Text size="xs" c="dimmed">
                  EMIs
                </Text>
                <Text fw={600}>{viewPlan.installment_count}</Text>
              </div>
              <div>
                <Text size="xs" c="dimmed">
                  Per EMI
                </Text>
                <Text fw={600}>{money(viewPlan.installment_amount)}</Text>
              </div>
              <div>
                <Text size="xs" c="dimmed">
                  Status
                </Text>
                <Badge tone={statusTone(viewPlan.status)}>{viewPlan.status}</Badge>
              </div>
            </Group>
            <DataTable columns={itemColumns} data={viewPlan.items ?? []} rowKey={(row) => row.id} />
          </Stack>
        ) : null}
      </Modal>
      <InstallmentPayModal
        target={payTarget}
        onClose={() => setPayTarget(null)}
        onPaid={refreshPlans}
      />
    </Stack>
  );
}
