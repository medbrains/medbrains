import { Group, Stack } from "@mantine/core";
import type { MpiMatchResult } from "@medbrains/types";
import { IconAlertTriangle, IconExternalLink } from "@tabler/icons-react";
import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Modal, TextArea, toast } from "@/components/ui";
import { patientsService } from "@/services/patients.service";
import { DuplicateMatchTable } from "./DuplicateMatchTable";

/** Shortest reason a registrar may give for registering past a likely match. */
export const MIN_OVERRIDE_REASON = 10;

interface DuplicateCheckModalProps {
  opened: boolean;
  matches: MpiMatchResult[];
  onOpenPatient: (match: MpiMatchResult) => void;
  /** Registers the new patient anyway; `reason` is the registrar's, trimmed. */
  onCreateAnyway: (reason: string) => void;
  onClose: () => void;
}

/**
 * Records why the registrar registered past a likely match, on the new
 * patient's access log (`duplicate_override`): CreatePatientRequest has no
 * reason field, and the duplicate review needs to see who overrode and why.
 * A failed log leaves the patient registered and says so in a toast that
 * stays: the reason must not vanish silently.
 */
export async function logDuplicateOverride(patientId: string, reason: string, t: TFunction) {
  try {
    await patientsService.recordPatientAccess(patientId, {
      access_type: "duplicate_override",
      notes: reason,
    });
  } catch {
    toast.warning(t("duplicate.reasonNotLoggedBody", { reason }), {
      title: t("duplicate.reasonNotLogged"),
      autoClose: false,
    });
  }
}

/** The candidate the check is surest of: the one "Open this patient" opens. */
export function topMatch(matches: MpiMatchResult[]): MpiMatchResult | undefined {
  return matches.reduce<MpiMatchResult | undefined>(
    (best, m) => (!best || m.score > best.score ? m : best),
    undefined,
  );
}

/**
 * The registration desk's duplicate check. Opening the likely match is the
 * primary action: a second UHID splits a patient's allergies and history
 * across two records (IPSG-1). Registering anyway is secondary and needs a
 * written reason, which the caller records against the new patient.
 */
export function DuplicateCheckModal({
  opened,
  matches,
  onOpenPatient,
  onCreateAnyway,
  onClose,
}: DuplicateCheckModalProps) {
  const { t } = useTranslation("patients");
  const [isAskingReason, setIsAskingReason] = useState(false);
  const [reason, setReason] = useState("");
  const [isReasonShown, setIsReasonShown] = useState(false);
  const best = topMatch(matches);
  const trimmed = reason.trim();
  const reasonError =
    isReasonShown && trimmed.length < MIN_OVERRIDE_REASON
      ? t("duplicate.reasonTooShort", { min: MIN_OVERRIDE_REASON })
      : undefined;

  /** Closes and forgets the half-written reason, so the next check starts clean. */
  const close = () => {
    setIsAskingReason(false);
    setReason("");
    setIsReasonShown(false);
    onClose();
  };

  /** Registers only once the reason is long enough; otherwise shows why not. */
  const confirm = () => {
    setIsReasonShown(true);
    if (trimmed.length < MIN_OVERRIDE_REASON) return;
    onCreateAnyway(trimmed);
    close();
  };

  return (
    <Modal opened={opened} onClose={close} title={t("title.potentialDuplicatesFound")} size="xl">
      <Stack gap="md">
        <Alert tone="warning" icon={<IconAlertTriangle size={16} />}>
          {t("registrationPage.duplicateAlert")}
        </Alert>
        <DuplicateMatchTable matches={matches} onCompleted={close} onOpen={onOpenPatient} />
        {isAskingReason ? (
          <TextArea
            label={t("duplicate.reasonLabel")}
            description={t("duplicate.reasonHint")}
            required
            data-autofocus
            value={reason}
            onChange={(e) => setReason(e.currentTarget.value)}
            error={reasonError}
          />
        ) : null}
        <Group justify="flex-end">
          <Button tone="ghost" onClick={close}>
            {t("cancel")}
          </Button>
          {isAskingReason ? (
            <Button tone="primary" onClick={confirm}>
              {t("duplicate.registerNew")}
            </Button>
          ) : (
            <>
              <Button tone="secondary" onClick={() => setIsAskingReason(true)}>
                {t("createAnyway")}
              </Button>
              {best && (
                <Button
                  tone="primary"
                  leftSection={<IconExternalLink size={16} />}
                  onClick={() => onOpenPatient(best)}
                >
                  {t("duplicate.openThis")}
                </Button>
              )}
            </>
          )}
        </Group>
      </Stack>
    </Modal>
  );
}
