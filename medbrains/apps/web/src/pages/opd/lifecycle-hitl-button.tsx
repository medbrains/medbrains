// OpdLifecycleHitlButton — order-aware OPD auto-finish HITL modal wired to the Rust engine.

import { SimpleGrid, Stack, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useHasPermission } from "@medbrains/stores";
import {
  type EvaluateOpdLifecycleRequest,
  type EvaluateOpdLifecycleResponse,
  type OpdLifecycleDecision,
  P,
} from "@medbrains/types";
import { IconCheck, IconShieldLock, IconSparkles } from "@tabler/icons-react";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import {
  Alert,
  Badge,
  type BadgeTone,
  Button,
  Checkbox,
  Modal,
  NumberField,
  Panel,
} from "@/components/ui";
import { opdService } from "@/services/opd.service";

export interface LifecycleDecisionMeta {
  tone: BadgeTone;
  label: string;
  guidance: string;
  canApproveFinish: boolean;
  hardBlocked: boolean;
}

/** Maps a deterministic OPD lifecycle decision to UI tone, guidance, and approval eligibility. */
export function lifecycleDecisionMeta(decision: OpdLifecycleDecision): LifecycleDecisionMeta {
  const m = (
    tone: BadgeTone,
    label: string,
    guidance: string,
    canApproveFinish = false,
    hardBlocked = false,
  ): LifecycleDecisionMeta => ({ tone, label, guidance, canApproveFinish, hardBlocked });
  switch (decision) {
    case "HardBlockedCriticalAlert":
      return m("danger", "Critical Lab Block", "Read back critical lab value first.", false, true);
    case "AwaitingClinicianSignOff":
      return m("warning", "Sign-Off Required", "Clinician sign-off required first.", false, true);
    case "AutoCloseEncounter":
      return m("success", "Auto-Close Ready", "Zero pending orders (Hands-Free).", true);
    case "DraftAutoClosePrompt":
      return m("accent", "Draft Close (HITL)", "Zero pending orders; confirm close.", true);
    case "StayOpenManual":
      return m("neutral", "Manual Policy", "OPD autonomy is Off; close manually when ready.");
    case "HoldForDiagnostics":
      return m("warning", "Hold: Diagnostics", "Keep open until lab or radiology reports arrive.");
    case "QueueZeroFeeReportReview":
      return m("primary", "Zero-Fee Review", "Normal results arrived; queue same-day review.");
    case "HoldForPharmacyDispense":
      return m("warning", "Hold: Pharmacy", "Keep open until prescribed medicines dispense.");
  }
}

const ORDER_FIELDS = [
  ["pending_lab_orders", "Pending lab"],
  ["pending_radiology_orders", "Pending radiology"],
  ["pending_pharmacy_orders", "Pending pharmacy"],
] as const;

const FLAG_FIELDS = [
  ["clinician_signed_off", "Clinician signed off consultation"],
  ["normal_diagnostic_results_arrived", "Normal diagnostic results arrived"],
  ["has_critical_lab_value", "Critical lab value flagged (statutory hard block)"],
] as const;

/** Clamps a numeric field value to a non-negative integer count for the lifecycle API. */
function toCount(val: string | number): number {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Renders the server-evaluated lifecycle decision card with inline HITL finish approval. */
function LifecycleDecisionCard({
  result,
  finishing,
  onApproveFinish,
}: {
  result: EvaluateOpdLifecycleResponse;
  finishing: boolean;
  onApproveFinish: () => void;
}) {
  const meta = lifecycleDecisionMeta(result.decision);
  return (
    <Panel
      title={`Hospital Policy: ${result.policy_mode}`}
      actions={<Badge tone={meta.tone}>{meta.label}</Badge>}
    >
      <Stack gap="xs">
        {meta.hardBlocked ? (
          <Alert
            tone={meta.tone === "danger" ? "danger" : "warning"}
            icon={<IconShieldLock size={16} aria-hidden="true" />}
            title={meta.label}
          >
            {meta.guidance}
          </Alert>
        ) : (
          <Text size="sm">{meta.guidance}</Text>
        )}
        {meta.canApproveFinish && (
          <Button
            tone="primary"
            size="xs"
            leftSection={<IconCheck size={16} aria-hidden="true" />}
            loading={finishing}
            onClick={onApproveFinish}
          >
            Approve & Finish Visit
          </Button>
        )}
      </Stack>
    </Panel>
  );
}

/**
 * In-place button + Modal next to "Finish visit" that evaluates the visit's order-aware
 * OPD lifecycle against the server's authoritative autonomy policy.
 */
export function OpdLifecycleHitlButton({
  pendingPharmacyOrders = 0,
  finishing,
  onApproveFinish,
}: {
  pendingPharmacyOrders?: number;
  finishing: boolean;
  onApproveFinish: () => void;
}) {
  const canEvaluate = useHasPermission(P.OPD.QUEUE.VIEW);
  const [opened, { open, close }] = useDisclosure(false);
  const [input, setInput] = useState<EvaluateOpdLifecycleRequest>({
    clinician_signed_off: true,
    pending_lab_orders: 0,
    pending_radiology_orders: 0,
    pending_pharmacy_orders: pendingPharmacyOrders,
    normal_diagnostic_results_arrived: false,
    has_critical_lab_value: false,
  });

  const mutation = useMutation({
    mutationFn: (payload: EvaluateOpdLifecycleRequest) => opdService.evaluateOpdLifecycle(payload),
  });
  if (!canEvaluate) return null;
  /** Updates a subset of the order snapshot before evaluating lifecycle transitions. */
  const patch = (next: Partial<EvaluateOpdLifecycleRequest>) =>
    setInput((prev) => ({ ...prev, ...next }));
  /** Closes the modal and completes the visit after clinician HITL approval. */
  const handleApprove = () => {
    close();
    onApproveFinish();
  };

  return (
    <>
      <Button
        tone="accent"
        leftSection={<IconSparkles size={16} aria-hidden="true" />}
        onClick={open}
      >
        Check Auto-Finish
      </Button>
      <Modal opened={opened} onClose={close} title="Order-Aware OPD Auto-Finish (HITL)" size="md">
        <Stack gap="sm">
          <SimpleGrid cols={3} spacing="xs">
            {ORDER_FIELDS.map(([key, label]) => (
              <NumberField
                key={key}
                label={label}
                min={0}
                value={input[key]}
                onChange={(v) => patch({ [key]: toCount(v) })}
              />
            ))}
          </SimpleGrid>
          {FLAG_FIELDS.map(([key, label]) => (
            <Checkbox
              key={key}
              label={label}
              checked={input[key]}
              onChange={(e) => patch({ [key]: e.currentTarget.checked })}
            />
          ))}
          <Button
            tone="accent"
            size="sm"
            leftSection={<IconSparkles size={16} aria-hidden="true" />}
            loading={mutation.isPending}
            onClick={() => mutation.mutate(input)}
          >
            Evaluate Lifecycle
          </Button>
          {mutation.isError && (
            <Alert tone="danger" title="Lifecycle check failed">
              {mutation.error instanceof Error ? mutation.error.message : "Lifecycle check failed."}
            </Alert>
          )}
          {mutation.data && (
            <LifecycleDecisionCard
              result={mutation.data}
              finishing={finishing}
              onApproveFinish={handleApprove}
            />
          )}
        </Stack>
      </Modal>
    </>
  );
}
