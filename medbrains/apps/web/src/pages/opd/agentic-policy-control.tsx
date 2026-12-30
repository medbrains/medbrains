// OpdAgenticPolicyControl — clean in-place OPD autonomy & HITL switchboard modal.

import { Group, Stack, Text } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { useHasPermission } from "@medbrains/stores";
import {
  type AgenticPolicyResponse,
  type AutonomyMode,
  type AutonomyPolicy,
  P,
  type StatutoryLockDescriptor,
} from "@medbrains/types";
import { IconShieldLock, IconSparkles } from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Badge, Button, Modal, Panel, Select } from "@/components/ui";
import { opdService } from "@/services/opd.service";
import { AgenticObservabilityPanel } from "./AgenticObservabilityPanel";

const QUERY_KEY = ["opd-agentic-policy"] as const;
type PolicyKey = keyof AutonomyPolicy;

const MODULE_META: ReadonlyArray<{ key: PolicyKey; label: string; hint: string }> = [
  {
    key: "registration_intake",
    label: "Registration & intake",
    hint: "ABHA QR / voice intake fill with duplicate guard",
  },
  {
    key: "triage_vitals",
    label: "Triage & vitals screening",
    hint: "Deterministic Red / Yellow / Green acuity classification",
  },
  {
    key: "opd_lifecycle",
    label: "OPD order-aware auto-finish",
    hint: "Auto-close zero-order visits; hold for pending orders",
  },
  {
    key: "lab_normal_dispatch",
    label: "Normal lab report dispatch",
    hint: "Auto-dispatch normal panels and wake zero-fee review",
  },
  {
    key: "pharmacy_staging",
    label: "Pharmacy FEFO staging",
    hint: "Pre-stage safe non-controlled FEFO baskets once Rx is signed",
  },
  {
    key: "housekeeping_turnover",
    label: "Housekeeping bed turnover",
    hint: "Trigger bed-clean tasks and release sanitized beds",
  },
];

const MODE_OPTIONS: ReadonlyArray<{ value: AutonomyMode; label: string }> = [
  { value: "Off", label: "Off (Manual)" },
  { value: "DraftAndConfirm", label: "Draft & Confirm (HITL)" },
  { value: "HandsFree", label: "Hands-Free (Auto)" },
];

/** Renders the immovable statutory hard-lock list inside the switchboard. */
function StatutoryLocksPanel({ locks }: { locks: readonly StatutoryLockDescriptor[] }) {
  const { t } = useTranslation("opd");
  return (
    <Panel
      title={t("agentic.hardLocksTitle", "Immovable Statutory Hard Locks")}
      actions={<Badge tone="danger">{t("agentic.hardLocksBadge", "Human-Locked")}</Badge>}
    >
      <Stack gap="xs">
        {locks.map((item) => (
          <Group key={item.lock} gap="xs" align="flex-start" wrap="nowrap">
            <IconShieldLock size={16} aria-hidden="true" />
            <Stack gap={2}>
              <Text size="xs" fw={600}>
                {item.lock}
              </Text>
              <Text size="xs" c="dimmed">
                {item.basis}
              </Text>
            </Stack>
          </Group>
        ))}
      </Stack>
    </Panel>
  );
}

/** Concise badge label for the active OPD lifecycle autonomy mode. */
export function autonomyModeShortLabel(mode: AutonomyMode | undefined): string {
  if (mode === "HandsFree") return "Auto";
  if (mode === "DraftAndConfirm") return "HITL";
  return "Off";
}

/** Renders the per-module autonomy selects, alerts, and statutory locks panel. */
function SwitchboardBody({
  data,
  isError,
  saveError,
  canManage,
  saving,
  onModeChange,
}: {
  data?: AgenticPolicyResponse;
  isError: boolean;
  saveError: boolean;
  canManage: boolean;
  saving: boolean;
  onModeChange: (key: PolicyKey, next: string | null) => void;
}) {
  const { t } = useTranslation("opd");
  const policy = data?.policy;
  return (
    <>
      {isError && (
        <Alert tone="danger" title={t("agentic.loadFailedTitle", "Could not load autonomy policy")}>
          {t(
            "agentic.loadFailedBody",
            "Policy read failed. Controls stay disabled until the server responds.",
          )}
        </Alert>
      )}
      {saveError && (
        <Alert tone="danger" title={t("agentic.saveFailedTitle", "Could not save change")}>
          {t("agentic.saveFailedBody", "The updated autonomy mode was not saved. Try again.")}
        </Alert>
      )}
      {policy && (
        <Stack gap="sm">
          {MODULE_META.map((mod) => (
            <Select
              key={mod.key}
              label={mod.label}
              description={mod.hint}
              data={[...MODE_OPTIONS]}
              value={policy[mod.key]}
              onChange={(val) => onModeChange(mod.key, val)}
              disabled={!canManage || saving}
              allowDeselect={false}
            />
          ))}
          {data?.statutory_locks && <StatutoryLocksPanel locks={data.statutory_locks} />}
        </Stack>
      )}
    </>
  );
}

/**
 * In-place header trigger + Modal showing the hospital's per-module AI autonomy
 * switchboard, immovable statutory hard locks, and hash-chained activity audit.
 */
export function OpdAgenticPolicyControl() {
  const { t } = useTranslation("opd");
  const canView = useHasPermission(P.OPD.QUEUE.VIEW);
  const canManage = useHasPermission(P.ADMIN.SETTINGS.GENERAL_MANAGE);
  const [opened, { open, close }] = useDisclosure(false);
  const [section, setSection] = useState<"policy" | "activity">("policy");
  const queryClient = useQueryClient();

  const { data, isError, isLoading } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => opdService.getAgenticPolicy(),
    enabled: canView,
  });

  const mutation = useMutation({
    mutationFn: (policy: AutonomyPolicy) => opdService.updateAgenticPolicy({ policy }),
    onSuccess: (saved: AgenticPolicyResponse) => queryClient.setQueryData(QUERY_KEY, saved),
  });

  if (!canView) return null;

  const policy = data?.policy;
  const opdMode = policy?.opd_lifecycle;
  const triggerLabel = isError
    ? t("agentic.triggerUnavailable", "AI Autonomy: Unavailable")
    : t("agentic.triggerLabel", {
        mode: autonomyModeShortLabel(opdMode),
        defaultValue: `AI Autonomy: ${autonomyModeShortLabel(opdMode)}`,
      });

  /** Persist a validated autonomy mode change for a single workflow module. */
  const handleModeChange = (key: PolicyKey, next: string | null) => {
    const valid = MODE_OPTIONS.find((opt) => opt.value === next)?.value;
    if (policy && canManage && valid) mutation.mutate({ ...policy, [key]: valid });
  };

  return (
    <>
      <Button
        tone={opdMode && opdMode !== "Off" ? "accent" : "secondary"}
        size="sm"
        leftSection={<IconSparkles size={16} aria-hidden="true" />}
        onClick={open}
        loading={isLoading}
      >
        {triggerLabel}
      </Button>

      <Modal
        opened={opened}
        onClose={close}
        title={t("agentic.modalTitle", "Hospital AI Autonomy & HITL Switchboard")}
        size="lg"
      >
        <Stack gap="md">
          <Group gap="xs">
            <Button
              size="xs"
              tone={section === "policy" ? "primary" : "secondary"}
              onClick={() => setSection("policy")}
            >
              Switchboard
            </Button>
            <Button
              size="xs"
              tone={section === "activity" ? "primary" : "secondary"}
              onClick={() => setSection("activity")}
            >
              Activity &amp; Audit
            </Button>
          </Group>
          {section === "activity" ? (
            <AgenticObservabilityPanel enabled={opened} />
          ) : (
            <SwitchboardBody
              data={data}
              isError={isError}
              saveError={mutation.isError}
              canManage={canManage}
              saving={mutation.isPending}
              onModeChange={handleModeChange}
            />
          )}
        </Stack>
      </Modal>
    </>
  );
}
