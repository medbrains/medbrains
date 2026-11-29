import { isHypertensiveCrisis } from "@medbrains/schemas";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui";
import {
  bloodPressureSplitLabel,
  gradeLabel,
  gradeTone,
  type VitalGrade,
} from "@/pages/opd/vitals-thresholds";

interface BloodPressureStatusProps {
  systolic?: number;
  diastolic?: number;
  grade: VitalGrade | null;
}

/**
 * The entry form's blood pressure grade in words beside its colour.
 *
 * When NEWS2 grades the systolic low and the ACC/AHA rule grades the diastolic
 * high (110/90), both are named, so neither finding is hidden behind one word.
 */
export function BloodPressureStatus({ systolic, diastolic, grade }: BloodPressureStatusProps) {
  const { t } = useTranslation("clinical");
  if (!grade || grade === "normal") return null;
  const words =
    bloodPressureSplitLabel(systolic, diastolic) ??
    (isHypertensiveCrisis(systolic, diastolic)
      ? t("vitals.hypertensiveCrisis", "Hypertensive crisis")
      : `${t("vitals.bloodPressure", "Blood pressure")}: ${gradeLabel(grade)}`);
  return (
    <Badge size="xs" tone={gradeTone(grade)} mt={4}>
      {words}
    </Badge>
  );
}
