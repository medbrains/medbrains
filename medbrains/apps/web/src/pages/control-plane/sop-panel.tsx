/** Verifiable DAG go-live SOP checklist panel with modal verify/waive actions (CP-1d). */
import { zodResolver } from "@hookform/resolvers/zod";
import { Group, Stack, Text, Title } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import type {
  GoLiveReadiness,
  SopChecklist,
  SopStep,
  StepStatus,
} from "@medbrains/api/modules/control-plane";
import { type SopTransitionFormValues, sopTransitionFormSchema } from "@medbrains/schemas";
import { useHasPermission } from "@medbrains/stores";
import { P } from "@medbrains/types";
import { IconCheck, IconChecklist } from "@tabler/icons-react";
import { useState } from "react";
import { type Control, Controller, type FieldErrors, useForm } from "react-hook-form";
import { Alert, Badge, Button, Card, Input, Modal, Table, TextArea } from "@/components/ui";
import { useTransitionSopMutation } from "./control-plane.queries";
import { LiveReadinessCard } from "./live-readiness-card";

interface SopPanelProps {
  checklist: SopChecklist | null;
  readiness: GoLiveReadiness | null;
  onUpdated: (checklist: SopChecklist, readiness: GoLiveReadiness) => void;
}

/** Maps a step status state to a semantic badge tone. */
function statusTone(state: StepStatus["state"]) {
  if (state === "verified") return "success" as const;
  if (state === "waived") return "warning" as const;
  if (state === "blocked") return "danger" as const;
  return "neutral" as const;
}

/** Renders the ordered table of go-live SOP steps and actionable Verify/Waive buttons. */
function SopStepsTable({
  steps,
  actionable,
  canManage,
  onAction,
}: {
  steps: SopStep[];
  actionable: Set<string>;
  canManage: boolean;
  onAction: (step: SopStep, mode: "verified" | "waived") => void;
}) {
  return (
    <Card padding="md" withBorder>
      <Table striped highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Step</Table.Th>
            <Table.Th>Phase</Table.Th>
            <Table.Th>Owner</Table.Th>
            <Table.Th>Status</Table.Th>
            <Table.Th>Actions</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {steps.map((step) => {
            const ready = actionable.has(step.id);
            const done = step.status.state === "verified" || step.status.state === "waived";
            return (
              <Table.Tr key={step.id}>
                <Table.Td>
                  <Text size="sm" fw={500}>
                    {step.title}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {step.id}
                  </Text>
                </Table.Td>
                <Table.Td>{step.phase}</Table.Td>
                <Table.Td>{step.owner}</Table.Td>
                <Table.Td>
                  <Badge tone={statusTone(step.status.state)}>{step.status.state}</Badge>
                </Table.Td>
                <Table.Td>
                  {!done && canManage && (
                    <Group gap="xs">
                      <Button
                        size="xs"
                        tone="primary"
                        leftSection={<IconCheck size={16} />}
                        disabled={!ready}
                        onClick={() => onAction(step, "verified")}
                      >
                        Verify
                      </Button>
                      <Button
                        size="xs"
                        tone="secondary"
                        disabled={!ready}
                        onClick={() => onAction(step, "waived")}
                      >
                        Waive
                      </Button>
                    </Group>
                  )}
                </Table.Td>
              </Table.Tr>
            );
          })}
        </Table.Tbody>
      </Table>
    </Card>
  );
}

/** Modal dialog collecting actor sign-off and evidence/rationale for one SOP step. */
function SopActionModal({
  opened,
  onClose,
  stepId,
  actionMode,
  pending,
  errorMessage,
  onSubmit,
  control,
  errors,
}: {
  opened: boolean;
  onClose: () => void;
  stepId: string;
  actionMode: "verified" | "waived";
  pending: boolean;
  errorMessage: string | null;
  onSubmit: () => void;
  control: Control<SopTransitionFormValues>;
  errors: FieldErrors<SopTransitionFormValues>;
}) {
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={actionMode === "verified" ? `Verify SOP step: ${stepId}` : `Waive SOP step: ${stepId}`}
      size="md"
      secondaryAction={{ label: "Cancel", onClick: onClose }}
      primaryAction={{
        label: actionMode === "verified" ? "Record verification" : "Record waiver",
        loading: pending,
        onClick: onSubmit,
      }}
    >
      <Stack gap="sm">
        {errorMessage && (
          <Alert tone="danger" title="Could not update SOP step">
            {errorMessage}
          </Alert>
        )}
        <Controller
          name="actor"
          control={control}
          render={({ field }) => (
            <Input
              label={actionMode === "verified" ? "Verified by" : "Waiver approved by"}
              placeholder="ops-lead@hospital"
              error={errors.actor?.message}
              {...field}
            />
          )}
        />
        <Controller
          name="note"
          control={control}
          render={({ field }) => (
            <TextArea
              label={actionMode === "verified" ? "Verification evidence" : "Waiver rationale"}
              placeholder="Ticket, restore drill hash, or formal sign-off note"
              minRows={3}
              error={errors.note?.message}
              {...field}
            />
          )}
        />
      </Stack>
    </Modal>
  );
}

/** Displays the readiness header card for the active facility go-live SOP checklist. */
function SopReadinessHeader({
  facilityName,
  readiness,
}: {
  facilityName: string;
  readiness: GoLiveReadiness;
}) {
  return (
    <Card padding="md" withBorder>
      <Group justify="space-between" align="center">
        <Group gap="xs">
          <IconChecklist size={20} />
          <Title order={4}>{facilityName} go-live SOP checklist</Title>
        </Group>
        <Group gap="xs">
          <Badge tone={readiness.ready_for_go_live ? "success" : "warning"}>
            {readiness.ready_for_go_live
              ? "Ready for go-live"
              : `${readiness.blocking_remaining} blocking remaining`}
          </Badge>
          <Badge tone="neutral">
            {readiness.completed_steps} / {readiness.total_steps} complete
          </Badge>
        </Group>
      </Group>
    </Card>
  );
}

/** Displays the DAG-ordered hospital setup SOP checklist and records verify/waive sign-offs. */
export function SopPanel({ checklist, readiness, onUpdated }: SopPanelProps) {
  const canManage = useHasPermission(P.CONTROL_PLANE.INTAKE_EVALUATE);
  const transitionMutation = useTransitionSopMutation();
  const [modalOpened, { open: openModal, close: closeModal }] = useDisclosure(false);
  const [selectedStep, setSelectedStep] = useState<SopStep | null>(null);
  const [actionMode, setActionMode] = useState<"verified" | "waived">("verified");
  const {
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<SopTransitionFormValues>({
    resolver: zodResolver(sopTransitionFormSchema),
    defaultValues: { actor: "", note: "" },
  });

  /** Opens the verify/waive dialog for the chosen SOP step and clears prior errors. */
  const openAction = (step: SopStep, mode: "verified" | "waived") => {
    setSelectedStep(step);
    setActionMode(mode);
    transitionMutation.reset();
    reset({ actor: "", note: "" });
    openModal();
  };

  /** Closes the SOP action dialog and clears any transient mutation error. */
  const handleCloseModal = () => {
    transitionMutation.reset();
    closeModal();
  };

  const submitTransition = handleSubmit((values) => {
    if (!checklist || !selectedStep) return;
    const newStatus: StepStatus =
      actionMode === "verified"
        ? { state: "verified", by: values.actor, evidence: values.note }
        : { state: "waived", by: values.actor, reason: values.note };
    transitionMutation.mutate(
      { checklist, stepId: selectedStep.id, newStatus },
      {
        onSuccess: (res) => {
          onUpdated(res.checklist, res.readiness);
          handleCloseModal();
        },
      },
    );
  });

  if (!checklist || !readiness) {
    return [
      <LiveReadinessCard key="live-readiness" />,
      <Card key="empty-sop" padding="md" withBorder>
        <Text size="sm" c="dimmed">
          Evaluate a hospital intake profile first to generate its tailored go-live SOP checklist.
        </Text>
      </Card>,
    ];
  }

  const errorMessage = transitionMutation.isError
    ? transitionMutation.error instanceof Error
      ? transitionMutation.error.message
      : "Prerequisite or audit validation failed."
    : null;

  return (
    <Stack gap="md" data-testid="control-plane-sop">
      <LiveReadinessCard />
      <SopReadinessHeader facilityName={checklist.facility_name} readiness={readiness} />
      <SopStepsTable
        steps={checklist.steps}
        actionable={new Set(readiness.next_actionable_ids)}
        canManage={canManage}
        onAction={openAction}
      />
      <SopActionModal
        opened={modalOpened}
        onClose={handleCloseModal}
        stepId={selectedStep?.id ?? ""}
        actionMode={actionMode}
        pending={transitionMutation.isPending}
        errorMessage={errorMessage}
        onSubmit={() => void submitTransition()}
        control={control}
        errors={errors}
      />
    </Stack>
  );
}
