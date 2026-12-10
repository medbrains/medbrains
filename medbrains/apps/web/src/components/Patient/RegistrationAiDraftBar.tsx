import type { PatientRegistrationFormInput } from "@medbrains/schemas";
import { useFormContext } from "react-hook-form";
import { AiIntakeBar } from "@/components/ai/AiIntakeBar";

const VALID_GENDERS = new Set(["male", "female", "other"]);

/** Applies an AI-extracted registration draft into the active React Hook Form without submitting. */
function applyDraftToForm(
  draft: Record<string, unknown>,
  setValue: ReturnType<typeof useFormContext<PatientRegistrationFormInput>>["setValue"],
) {
  const opts = { shouldDirty: true, shouldValidate: true };
  if (typeof draft.first_name === "string" && draft.first_name) {
    setValue("first_name", draft.first_name, opts);
  }
  if (typeof draft.last_name === "string" && draft.last_name) {
    setValue("last_name", draft.last_name, opts);
  }
  if (typeof draft.full_name_local === "string" && draft.full_name_local) {
    setValue("full_name_local", draft.full_name_local, opts);
  }
  if (typeof draft.gender === "string" && VALID_GENDERS.has(draft.gender)) {
    setValue("gender", draft.gender as "male" | "female" | "other", opts);
  }
  if (typeof draft.age_years === "number" && Number.isFinite(draft.age_years)) {
    setValue("age_years", Math.round(draft.age_years), opts);
  }
  if (typeof draft.phone === "string" && draft.phone) {
    setValue("phone", draft.phone.replace(/^\+\d{1,3}/, ""), opts);
  }
  if (typeof draft.address_city === "string" && draft.address_city) {
    setValue("city", draft.address_city, opts);
  }
}

/** Non-intrusive Hindi/Indic AI registration draft bar; hidden when hospital AI is off. */
export function RegistrationAiDraftBar() {
  const { setValue } = useFormContext<PatientRegistrationFormInput>();
  return (
    <AiIntakeBar
      kind="registration"
      placeholder="e.g. रमेश कुमार, 45 साल, पुरुष, फोन 9876543210, चेन्नई"
      onDraft={(draft) => applyDraftToForm(draft, setValue)}
    />
  );
}
