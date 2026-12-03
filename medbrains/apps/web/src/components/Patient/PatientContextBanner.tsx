// PatientContextBanner — alert chips at the top of any
// patient-touching clinical or financial screen. Renders the
// denormalized blob from GET /api/patients/{id}/context.
//
// Severity grouping:
//   - red:    drug allergies, MLC, outstanding balance, deceased flag
//   - amber:  pending consents, no recent vitals, missing demographics
//   - info:   VIP, primary insurance, language preference
//
// Plan section 1 — feeds form defaults via the hook elsewhere.

import { Box, Group, Skeleton, Tooltip } from "@mantine/core";
import type { BillingLaneName, PatientContext } from "@medbrains/types";
import {
  PATIENT_NAME_FIELD_ACCESS_KEYS,
  PATIENT_UHID_FIELD_ACCESS_KEY,
  patientContextSignal,
} from "@medbrains/types";
import {
  IconAlertTriangle,
  IconBan,
  IconCash,
  IconHeartbeat,
  IconShieldCheck,
  IconStarFilled,
  IconUserExclamation,
} from "@tabler/icons-react";
import type { ComponentType, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { OperationalSignal } from "@/components/OperationalSignal";
import { useProtectedFieldValue } from "@/components/PermissionedFieldValue";
import { DueChip } from "@/components/payments/collect/DueChip";
import { useCanCollect } from "@/components/payments/collect/use-dues";
import { usePatientContext } from "@/hooks/usePatientContext";
import { patientIdentitySubline, patientInitials } from "@/utils/patient-identity";
import styles from "./PatientContextBanner.module.scss";
import { PatientContextFault } from "./PatientContextFault";

/** Which chips a screen cares about. Safety/identity chips
 * (deceased, MLC, VIP, insurance, balance) show everywhere;
 * clinical-only chips (vitals, allergies, consents) are noise at a
 * cash counter and stay off financial screens. */
type PatientContextVariant = "clinical" | "financial";

type PatientContextChipScope = "all" | "clinical";

interface PatientContextBannerProps {
  patientId: string | null | undefined;
  /** Hide the loading skeleton, where the parent already shows one. */
  hideLoadingState?: boolean;
  variant?: PatientContextVariant;
  /** Only the signal chips (no frame, no identity line), to sit inline in a header. */
  inline?: boolean;
  /** "compact" strip (default) or a large "detail" header for full pages. */
  surface?: "compact" | "detail";
  /** The screen's department: a user who collects it gets "₹X due · Collect". */
  collectLane?: BillingLaneName;
  /** Narrow the chip's dues to this visit's bills. */
  collectEncounterId?: string;
  /** Chip keys a screen already shows in full elsewhere (the OPD visit's strip names allergies). */
  omitChips?: readonly string[];
}

interface PatientContextChip {
  key: string;
  node: ReactNode;
  scope: PatientContextChipScope;
  severity: "critical" | "info" | "warning";
}

function PatientContextIdentity({
  data,
  surface = "compact",
}: {
  data: PatientContext;
  surface?: "compact" | "detail";
}) {
  const protectedUhid = useProtectedFieldValue({
    fieldCode: PATIENT_UHID_FIELD_ACCESS_KEY,
    value: data.uhid,
    kind: "identifier",
  });
  const protectedName = useProtectedFieldValue({
    fieldCodes: PATIENT_NAME_FIELD_ACCESS_KEYS,
    value: data.full_name,
    kind: "name",
  });
  const restrictionLabel = [protectedUhid.restrictionLabel, protectedName.restrictionLabel]
    .filter(Boolean)
    .join("; ");

  const nameStr = typeof protectedName.displayValue === "string" ? protectedName.displayValue : "";
  const uhidStr =
    typeof protectedUhid.displayValue === "string"
      ? protectedUhid.displayValue
      : String(protectedUhid.displayValue ?? "");
  const sub = patientIdentitySubline({
    uhid: uhidStr,
    ageYears: data.age_years,
    gender: data.gender,
    opd: data,
  });

  const identity =
    surface === "detail" ? (
      <Box className={styles.identity}>
        <Box className={styles.avatarLg} aria-hidden="true">
          {patientInitials(nameStr)}
        </Box>
        <Box className={styles.idText}>
          <Box className={styles.nameLg}>{protectedName.displayValue}</Box>
          <Box className={styles.factsLg}>{sub}</Box>
        </Box>
      </Box>
    ) : (
      <Box className={styles.identity}>
        <Box className={styles.avatar} aria-hidden="true">
          {patientInitials(nameStr)}
        </Box>
        <Box className={styles.idText}>
          <Box className={styles.name}>{protectedName.displayValue}</Box>
          <Box className={styles.sub}>{sub}</Box>
        </Box>
      </Box>
    );

  if (!restrictionLabel) {
    return identity;
  }

  return (
    <Tooltip label={restrictionLabel} withArrow>
      {identity}
    </Tooltip>
  );
}

function ProtectedBalanceAmount({ balance }: { balance: number }) {
  const protectedBalance = useProtectedFieldValue({
    fieldCode: "billing.amount",
    value: balance,
    kind: "money",
  });

  return <>{protectedBalance.displayValue}</>;
}

/** The patient's alert chips; a failed read shows a fault, never an empty banner (rule 6). */
export function PatientContextBanner({
  patientId,
  hideLoadingState = false,
  variant = "clinical",
  inline = false,
  surface = "compact",
  collectLane,
  collectEncounterId,
  omitChips = [],
}: PatientContextBannerProps) {
  const { t } = useTranslation("patients");
  const { data, isLoading, refetch } = usePatientContext(patientId);
  const canCollect = useCanCollect(collectLane);

  if (!patientId) return null;

  if (isLoading) {
    if (hideLoadingState) return null;
    return <Skeleton height={36} mb="sm" radius="sm" />;
  }

  if (!data) return <PatientContextFault variant={variant} onRetry={() => void refetch()} />;

  const balance = Number(data.outstanding_balance);
  const hasBalance = Number.isFinite(balance) && balance > 0;
  const hasDrugAllergies = data.drug_allergies.length > 0;
  const hasKnownAllergies = !data.no_known_allergies && data.known_allergies.length > 0;
  const hasPendingConsents = data.pending_consents.length > 0;

  const chips: PatientContextChip[] = [];

  const pushChip = (
    kind: Parameters<typeof patientContextSignal>[0],
    key: string,
    label: ReactNode,
    icon?: ComponentType<{ className?: string; size?: number; stroke?: number }>,
    value?: ReactNode,
    scope: PatientContextChipScope = "all",
  ) => {
    const signal = patientContextSignal(kind);
    chips.push({
      key,
      scope,
      severity: signal.severity,
      node: (
        <OperationalSignal
          icon={icon}
          label={label}
          shape={signal.shape}
          size="xs"
          tone={signal.tone}
          value={value}
        />
      ),
    });
  };

  if (data.is_deceased) {
    pushChip("deceased", "deceased", t("contextSignals.deceased"), IconBan);
  }

  if (data.is_medico_legal) {
    pushChip(
      "medico_legal",
      "mlc",
      t("contextSignals.mlc"),
      IconUserExclamation,
      data.mlc_number ?? undefined,
    );
  }

  if (hasDrugAllergies) {
    const signal = patientContextSignal("drug_allergy");
    chips.push({
      key: "drug-allergies",
      scope: "clinical",
      severity: signal.severity,
      node: (
        <Tooltip label={data.drug_allergies.join(", ")} multiline w={260}>
          <OperationalSignal
            icon={IconAlertTriangle}
            label={t("contextSignals.drugAllergies", { count: data.drug_allergies.length })}
            shape={signal.shape}
            size="xs"
            tone={signal.tone}
          />
        </Tooltip>
      ),
    });
  }

  if (hasKnownAllergies) {
    const signal = patientContextSignal("allergy");
    chips.push({
      key: "allergies",
      scope: "clinical",
      severity: signal.severity,
      node: (
        <Tooltip
          label={data.known_allergies.map((a) => `${a.substance} (${a.severity})`).join(", ")}
          multiline
          w={260}
        >
          <OperationalSignal
            icon={IconAlertTriangle}
            label={t("contextSignals.otherAllergies", { count: data.known_allergies.length })}
            shape={signal.shape}
            size="xs"
            tone={signal.tone}
          />
        </Tooltip>
      ),
    });
  }

  if (canCollect) {
    chips.push({
      key: "balance",
      scope: "all",
      severity: "critical",
      node: (
        <DueChip patientId={data.patient_id} lane={collectLane} encounterId={collectEncounterId} />
      ),
    });
  } else if (hasBalance) {
    pushChip(
      "balance_due",
      "balance",
      t("contextSignals.outstanding"),
      IconCash,
      <ProtectedBalanceAmount balance={balance} />,
    );
  }

  if (hasPendingConsents) {
    const signal = patientContextSignal("consent_pending");
    chips.push({
      key: "consents",
      scope: "clinical",
      severity: signal.severity,
      node: (
        <Tooltip
          label={data.pending_consents.map((c) => `${c.consent_type} (${c.status})`).join(", ")}
          multiline
          w={260}
        >
          <OperationalSignal
            label={t("contextSignals.pendingConsents", { count: data.pending_consents.length })}
            shape={signal.shape}
            size="xs"
            tone={signal.tone}
          />
        </Tooltip>
      ),
    });
  }

  if (!data.last_vitals) {
    pushChip(
      "vitals_missing",
      "no-vitals",
      t("contextSignals.noVitals"),
      IconHeartbeat,
      undefined,
      "clinical",
    );
  }

  if (data.is_vip) {
    pushChip("vip", "vip", t("contextSignals.vip"), IconStarFilled);
  }

  if (data.primary_insurance) {
    pushChip("insurance", "insurance", data.primary_insurance.provider_name, IconShieldCheck);
  }

  if (data.no_known_allergies && !hasDrugAllergies) {
    pushChip(
      "no_known_allergies",
      "nka",
      t("contextSignals.noKnownAllergies"),
      undefined,
      undefined,
      "clinical",
    );
  }

  const visibleChips = chips.filter(
    (chip) => (variant !== "financial" || chip.scope === "all") && !omitChips.includes(chip.key),
  );

  // Detail surface — large header for full pages; always shows identity even
  // when there are no signal chips.
  if (surface === "detail") {
    return (
      <Box className={styles.detail}>
        <PatientContextIdentity data={data} surface="detail" />
        {visibleChips.length > 0 && (
          <Box className={styles.detailChips}>
            {visibleChips.map((chip) => (
              <span key={chip.key}>{chip.node}</span>
            ))}
          </Box>
        )}
      </Box>
    );
  }

  if (visibleChips.length === 0) return null;

  // Inline mode: just the chips, to embed next to a header's identity chips.
  if (inline) {
    return (
      <Group gap="xs" wrap="wrap" align="center">
        {visibleChips.map((chip) => (
          <span key={chip.key}>{chip.node}</span>
        ))}
      </Group>
    );
  }

  // Clean rx-suite header — neutral surface; chips carry their own colour.
  return (
    <Box className={styles.banner}>
      <PatientContextIdentity data={data} />
      <Box className={styles.chips}>
        {visibleChips.map((chip) => (
          <span key={chip.key}>{chip.node}</span>
        ))}
      </Box>
    </Box>
  );
}
