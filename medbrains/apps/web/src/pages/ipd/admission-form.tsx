import type { CreateAdmissionResponse } from "@medbrains/types";

// IPD AdmissionForm — split from ipd.tsx (pure move).

import { zodResolver } from "@hookform/resolvers/zod";
import { Group, NumberInput, Select, Stack, Textarea, TextInput } from "@mantine/core";
import type { IpdAdmissionFormInput } from "@medbrains/schemas";
import { ipdAdmissionFormSchema } from "@medbrains/schemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type Control, Controller, type FieldErrors, useForm } from "react-hook-form";
import { useClinicalEmit } from "@/components";
import { BedSelect } from "@/components/BedSelect";
import { DepartmentSelect } from "@/components/DepartmentSelect";
import { DoctorSearchSelect } from "@/components/DoctorSearchSelect";
import { PatientSearchSelect } from "@/components/PatientSearchSelect";
import { Button, toast } from "@/components/ui";
import { WardSelect } from "@/components/WardSelect";
import {
  DEFAULT_IPD_ADMISSION_VALUES,
  IPD_ADMISSION_SOURCE_OPTIONS,
  normalizeIpdAdmissionSource,
  toCreateAdmissionRequest,
} from "@/forms/ipd.form";
import { ipdService } from "@/services/ipd.service";
import { AdmissionBedPicker } from "./AdmissionBedPicker";
import { RoomEligibilityNotice, useRoomConsent } from "./room-eligibility-notice";

interface AdmissionFormProps {
  initialPatientId?: string;
  initialDepartmentId?: string;
  initialWardId?: string;
  initialBedId?: string;
  onCancel?: () => void;
  onCreated?: (result: CreateAdmissionResponse) => void;
}

/** Renders optional referral details when admission_source is "referral". */
function ReferralFields({ control }: { control: Control<IpdAdmissionFormInput> }) {
  return (
    <>
      <Controller
        control={control}
        name="referral_from"
        render={({ field }) => <TextInput label="Referral From" {...field} />}
      />
      <Controller
        control={control}
        name="referral_doctor"
        render={({ field }) => <TextInput label="Referral Doctor" {...field} />}
      />
      <Controller
        control={control}
        name="referral_notes"
        render={({ field }) => <Textarea label="Referral Notes" {...field} />}
      />
    </>
  );
}

/** Renders optional admission weight and height fields side-by-side. */
function AnthropometricsFields({
  control,
  errors,
}: {
  control: Control<IpdAdmissionFormInput>;
  errors: FieldErrors<IpdAdmissionFormInput>;
}) {
  return (
    <Group grow>
      <Controller
        control={control}
        name="admission_weight_kg"
        render={({ field }) => (
          <NumberInput
            label="Weight (kg)"
            value={field.value}
            onChange={field.onChange}
            error={errors.admission_weight_kg?.message}
            min={0}
            max={500}
            decimalScale={2}
          />
        )}
      />
      <Controller
        control={control}
        name="admission_height_cm"
        render={({ field }) => (
          <NumberInput
            label="Height (cm)"
            value={field.value}
            onChange={field.onChange}
            error={errors.admission_height_cm?.message}
            min={0}
            max={300}
            decimalScale={2}
          />
        )}
      />
    </Group>
  );
}

/** Interconnected IPD Admission form linking Department -> Doctor -> Ward -> Bed. */
export function AdmissionForm({
  initialPatientId = "",
  initialDepartmentId = "",
  initialWardId = "",
  initialBedId = "",
  onCancel,
  onCreated,
}: AdmissionFormProps) {
  const emit = useClinicalEmit();
  const queryClient = useQueryClient();
  const {
    control,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<IpdAdmissionFormInput>({
    resolver: zodResolver(ipdAdmissionFormSchema),
    defaultValues: {
      ...DEFAULT_IPD_ADMISSION_VALUES,
      patient_id: initialPatientId,
      department_id: initialDepartmentId,
      ward_id: initialWardId,
      bed_id: initialBedId,
    },
  });
  const admissionSource = watch("admission_source");
  const departmentId = watch("department_id");
  const wardId = watch("ward_id");
  const patientId = watch("patient_id");
  const bedId = watch("bed_id") ?? "";
  const [roomConsent, setRoomConsent] = useRoomConsent(bedId);

  const resetAdmissionForm = () =>
    reset({
      ...DEFAULT_IPD_ADMISSION_VALUES,
      patient_id: initialPatientId,
    });

  const createMutation = useMutation({
    mutationFn: (values: IpdAdmissionFormInput) =>
      ipdService.createAdmission({
        ...toCreateAdmissionRequest(values),
        room_consent: roomConsent,
      }),
    onSuccess: (result, variables) => {
      void queryClient.invalidateQueries({ queryKey: ["admissions"] });
      toast.success("Patient admitted successfully", { title: "Admitted" });
      const eventPayload = {
        admission_id: result.admission.id,
        patient_id: variables.patient_id,
        department_id: variables.department_id,
        bed_id: result.admission.bed_id,
        encounter_id: result.admission.encounter_id,
        source_record_id: result.admission.id,
      };
      emit("ipd.admission.created", eventPayload);
      if (result.admission.bed_id) emit("bed.assigned", eventPayload);
      resetAdmissionForm();
      onCreated?.(result);
    },
    onError: () => {
      toast.error("Failed to create admission", { title: "Error" });
    },
  });

  return (
    <Stack component="form" onSubmit={handleSubmit((values) => createMutation.mutate(values))}>
      <Controller
        control={control}
        name="patient_id"
        render={({ field }) => (
          <PatientSearchSelect
            value={field.value}
            onChange={field.onChange}
            error={errors.patient_id?.message}
            required
          />
        )}
      />
      <Controller
        control={control}
        name="department_id"
        render={({ field }) => (
          <DepartmentSelect
            departmentType="clinical"
            value={field.value}
            onChange={(nextDeptId) => {
              if (nextDeptId !== field.value) {
                setValue("ward_id", "");
                setValue("bed_id", "");
              }
              field.onChange(nextDeptId);
            }}
            error={errors.department_id?.message}
            required
          />
        )}
      />
      <Controller
        control={control}
        name="doctor_id"
        render={({ field }) => (
          <DoctorSearchSelect
            label="Admitting doctor"
            departmentIds={departmentId ? [departmentId] : []}
            value={field.value}
            onChange={field.onChange}
            error={errors.doctor_id?.message}
            required
          />
        )}
      />
      <AdmissionBedPicker
        departmentId={departmentId}
        wardId={wardId ?? ""}
        bedId={bedId}
        onSelectWard={(w, d) => {
          if (w !== wardId) setValue("bed_id", "");
          setValue("ward_id", w);
          if (d && !departmentId) setValue("department_id", d);
        }}
        onSelectBed={({ bedId: b, wardId: w, departmentId: d }) => {
          setValue("bed_id", b);
          if (w) setValue("ward_id", w);
          if (d && !departmentId) setValue("department_id", d);
        }}
      />
      <Controller
        control={control}
        name="ward_id"
        render={({ field }) => (
          <WardSelect
            departmentId={departmentId || undefined}
            value={field.value}
            onChange={(nextWardId) => {
              if (nextWardId !== field.value) setValue("bed_id", "");
              field.onChange(nextWardId);
            }}
          />
        )}
      />
      <Controller
        control={control}
        name="bed_id"
        render={({ field }) => (
          <BedSelect value={field.value} onChange={field.onChange} wardId={wardId || undefined} />
        )}
      />
      <RoomEligibilityNotice patientId={patientId} bedId={bedId} onConsentChange={setRoomConsent} />
      <Controller
        control={control}
        name="admission_source"
        render={({ field }) => (
          <Select
            label="Admission Source"
            data={IPD_ADMISSION_SOURCE_OPTIONS}
            value={field.value}
            onChange={(value) => field.onChange(normalizeIpdAdmissionSource(value))}
            error={errors.admission_source?.message}
            clearable
          />
        )}
      />
      {admissionSource === "referral" && <ReferralFields control={control} />}
      <AnthropometricsFields control={control} errors={errors} />
      <Controller
        control={control}
        name="expected_discharge_date"
        render={({ field }) => <TextInput label="Expected Discharge Date" type="date" {...field} />}
      />
      <Controller
        control={control}
        name="notes"
        render={({ field }) => <Textarea label="Notes" {...field} />}
      />
      <Group justify="flex-end">
        {onCancel && (
          <Button tone="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button tone="primary" type="submit" loading={createMutation.isPending}>
          Admit Patient
        </Button>
      </Group>
    </Stack>
  );
}
