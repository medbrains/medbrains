import { Stack } from "@mantine/core";
import { useMemo } from "react";
import { useForm } from "react-hook-form";
import { Modal } from "@/components/ui";
import {
  OncologyAnthracyclineFields,
  OncologyAnthroRenalFields,
  type OncologyFormValues,
  OncologyResultsCard,
} from "./OncologyDosingSections";
import {
  checkAnthracyclineCumulative,
  computeCalvertCarboplatin,
  computeOncologyBsa,
} from "./oncology-dosing";

/** Computes Cockcroft-Gault creatinine clearance (mL/min) for Calvert carboplatin dosing. */
export function computeCockcroftGaultCrCl(
  ageYears: number,
  weightKg: number,
  serumCreatinineMgDl: number,
  sex: "male" | "female",
): number | null {
  if (
    !Number.isFinite(ageYears) ||
    !Number.isFinite(weightKg) ||
    !Number.isFinite(serumCreatinineMgDl) ||
    ageYears <= 0 ||
    ageYears >= 130 ||
    weightKg <= 0 ||
    serumCreatinineMgDl <= 0
  ) {
    return null;
  }
  const factor = sex === "female" ? 0.85 : 1.0;
  const crcl = (((140 - ageYears) * weightKg) / (72 * serumCreatinineMgDl)) * factor;
  return Math.round(crcl * 10) / 10;
}

const DEFAULT_ONCOLOGY_VALUES: OncologyFormValues = {
  heightCm: 165,
  weightKg: 65,
  priorCycleWeightKg: "",
  ageYears: 54,
  sex: "female",
  serumCreatinineMgDl: 0.9,
  targetAuc: 5,
  priorDoxorubicinMgM2: 0,
  plannedDoxorubicinMgM2: 60,
};

interface Props {
  opened: boolean;
  onClose: () => void;
}

/**
 * Oncology BSA (Mosteller/DuBois), Cockcroft-Gault CrCl, Carboplatin Calvert AUC, and
 * cumulative Doxorubicin cardiotoxicity calculator modal (`MB-284`).
 */
export function OncologyDosingModal({ opened, onClose }: Props) {
  const { control, watch } = useForm<OncologyFormValues>({
    defaultValues: DEFAULT_ONCOLOGY_VALUES,
  });

  const v = watch();
  const priorWt =
    typeof v.priorCycleWeightKg === "number" && v.priorCycleWeightKg > 0
      ? v.priorCycleWeightKg
      : null;
  const bsa = useMemo(
    () => computeOncologyBsa(Number(v.heightCm), Number(v.weightKg), priorWt),
    [v.heightCm, v.weightKg, priorWt],
  );
  const crcl = useMemo(
    () =>
      computeCockcroftGaultCrCl(
        Number(v.ageYears),
        Number(v.weightKg),
        Number(v.serumCreatinineMgDl),
        v.sex,
      ),
    [v.ageYears, v.weightKg, v.serumCreatinineMgDl, v.sex],
  );
  const calvert = useMemo(
    () => (crcl != null ? computeCalvertCarboplatin(Number(v.targetAuc), crcl) : null),
    [v.targetAuc, crcl],
  );
  const projectedDoxo = Number(v.priorDoxorubicinMgM2 || 0) + Number(v.plannedDoxorubicinMgM2 || 0);
  const anthraStatus = checkAnthracyclineCumulative(
    Number(v.priorDoxorubicinMgM2 || 0),
    Number(v.plannedDoxorubicinMgM2 || 0),
  );

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title="Oncology BSA & Calvert Dosing Calculator"
      size="lg"
    >
      <Stack gap="sm">
        <OncologyAnthroRenalFields control={control} />
        <OncologyAnthracyclineFields control={control} />
        <OncologyResultsCard
          bsa={bsa}
          crcl={crcl}
          calvert={calvert}
          anthraStatus={anthraStatus}
          projectedDoxo={projectedDoxo}
        />
      </Stack>
    </Modal>
  );
}
