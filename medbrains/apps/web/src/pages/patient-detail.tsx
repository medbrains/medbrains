import { useParams } from "react-router";
import { ClinicalEventProvider } from "@/components/ClinicalEventProvider";
import { PhiGuard } from "@/components/PhiGuard";
import { PatientDetailPageInner } from "./patient-detail/page-inner";

/** Patient detail route wrapped in clinical events and screen PHI deterrence. */
export function PatientDetailPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <ClinicalEventProvider moduleCode="patients" contextCode="patient-detail">
      <PhiGuard subject={id ? `patient:${id}` : undefined}>
        <PatientDetailPageInner />
      </PhiGuard>
    </ClinicalEventProvider>
  );
}
