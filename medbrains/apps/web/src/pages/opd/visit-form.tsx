// OPD OpdVisitForm — split from opd.tsx (pure move).

import { zodResolver } from "@hookform/resolvers/zod";
import { Group, Select, Stack, Textarea } from "@mantine/core";
import type { OpdQueueVisitFormInput } from "@medbrains/schemas";
import { opdQueueVisitFormSchema } from "@medbrains/schemas";
import { useHasPermission } from "@medbrains/stores";
import type { CreateEncounterResponse } from "@medbrains/types";
import { P } from "@medbrains/types";
import { IconAlertTriangle } from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type BaseSyntheticEvent, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useEffectOnce } from "react-use";
import { DoctorSearchSelect, PatientSearchSelect, useClinicalEmit } from "@/components";
import { OPD_NUMBER_QUERY_KEY } from "@/components/Patient/OpdNumberRow";
import {
  type VisitOpdEntry,
  VisitOpdNumberField,
  visitOpdFieldsFromCache,
} from "@/components/Patient/VisitOpdNumberField";
import { useCollectAtCheckIn } from "@/components/payments/collect/use-collect-at-checkin";
import { Alert, Button, toast } from "@/components/ui";
import {
  DEFAULT_OPD_QUEUE_VISIT_FORM_VALUES,
  OPD_VISIT_TYPE_OPTIONS,
  toCreateEncounterRequest,
  toEncounterCreatedEvent,
} from "@/forms/opd-visit.form";
import { soleOption } from "@/lib/sole-option";
import { ipdService } from "@/services/ipd.service";
import { opdService } from "@/services/opd.service";
import { LastVisitHint } from "./LastVisitHint";
import { useOpdFacilityOptions, VisitFacilityField } from "./opd-facility";
import { useActiveCampOptions } from "./use-active-camp-options";
import { useOpdDepartmentOptions } from "./use-opd-department-options";

const lastVisitKey = (patientId: string) => ["opd-last-visit", patientId];

interface OpdVisitFormProps {
  initialPatientId?: string;
  onCancel: () => void;
  onCreated: (result: CreateEncounterResponse) => void;
}

export function OpdVisitForm({ initialPatientId = "", onCancel, onCreated }: OpdVisitFormProps) {
  const emit = useClinicalEmit();
  const queryClient = useQueryClient();
  const collectAtCheckIn = useCollectAtCheckIn();
  const {
    control,
    getFieldState,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<OpdQueueVisitFormInput>({
    resolver: zodResolver(opdQueueVisitFormSchema),
    defaultValues: {
      ...DEFAULT_OPD_QUEUE_VISIT_FORM_VALUES,
      patient_id: initialPatientId,
    },
  });
  const visitType = watch("visit_type");
  const [opdEntry, setOpdEntry] = useState<VisitOpdEntry>({});
  const selectedPatientId = watch("patient_id");

  const canListAdmissions = useHasPermission(P.IPD.ADMISSIONS_LIST);
  // An admitted patient can't start a new OPD visit (admission from OPD stays allowed).
  const { data: activeAdmissions } = useQuery({
    queryKey: ["patient-active-admissions", selectedPatientId],
    queryFn: () => ipdService.listAdmissions({ patient_id: selectedPatientId, status: "admitted" }),
    // The desk may not list admissions; the server refuses the visit itself
    // and says why, and that message is shown below.
    enabled: Boolean(selectedPatientId) && canListAdmissions,
  });
  const hasActiveAdmission = (activeAdmissions?.admissions ?? []).length > 0;

  // A returning patient goes back to the doctor who saw them, unless the
  // desk has already chosen one for today.
  const lastVisit = useQuery({
    queryKey: lastVisitKey(selectedPatientId),
    queryFn: () => opdService.getLastOpdVisit(selectedPatientId),
    enabled: Boolean(selectedPatientId),
  });
  const prefillFromLastVisit = async (patientId: string) => {
    if (!patientId) return;
    const last = await queryClient
      .fetchQuery({
        queryKey: lastVisitKey(patientId),
        queryFn: () => opdService.getLastOpdVisit(patientId),
      })
      .catch(() => null);
    if (!getFieldState("department_id").isDirty) {
      // A first visit has no department to carry over; validating the empty
      // field here told the desk it had made a mistake before it had chosen.
      const departmentId = last?.department_id ?? null;
      setValue("department_id", departmentId, { shouldValidate: departmentId !== null });
    }
    if (!getFieldState("doctor_id").isDirty) {
      setValue("doctor_id", last?.doctor_id ?? null);
    }
  };
  useEffectOnce(() => {
    void prefillFromLastVisit(initialPatientId);
  });

  const { options: departmentOptions, unavailable } = useOpdDepartmentOptions();
  const { options: facilityOptions, unavailable: facilityUnavailable } = useOpdFacilityOptions();
  // One department or facility (a single-campus hospital): filled silently, not asked for.
  const soleDepartment = soleOption(departmentOptions, watch("department_id"));
  const soleFacility = soleOption(facilityOptions, watch("facility_id") ?? null);
  /** Submits the visit, filling sole department/facility silently when pickers are hidden. */
  const submitVisit = (event?: BaseSyntheticEvent) => {
    if (soleDepartment) setValue("department_id", soleDepartment.value);
    if (visitType !== "emergency" && soleFacility) setValue("facility_id", soleFacility.value);
    return handleSubmit((values) => createMutation.mutate(values))(event);
  };

  const camps = useActiveCampOptions();

  const createMutation = useMutation({
    mutationFn: (values: OpdQueueVisitFormInput) =>
      opdService.createEncounter({
        ...toCreateEncounterRequest(values),
        ...visitOpdFieldsFromCache(queryClient, values.patient_id, opdEntry),
      }),
    onSuccess: (result) => {
      setOpdEntry({});
      void queryClient.invalidateQueries({ queryKey: OPD_NUMBER_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: ["patient-context"] });
      void queryClient.invalidateQueries({ queryKey: ["opd-queue"] });
      void queryClient.invalidateQueries({ queryKey: ["opd-appointments"] });
      // The desk reads the number out to the patient, so the toast carries it,
      // or says why the queue gave none.
      toast.success(
        result.token_number
          ? `Token ${result.token_number}`
          : (result.token_refused ?? "Patient added to queue"),
        { title: "Visit created" },
      );
      void collectAtCheckIn(result.encounter.patient_id, result.encounter.id);
      emit("opd.encounter.created", toEncounterCreatedEvent(result));
      reset({ ...DEFAULT_OPD_QUEUE_VISIT_FORM_VALUES, patient_id: initialPatientId });
      onCreated(result);
    },
    onError: (error: Error) => {
      void queryClient.invalidateQueries({ queryKey: OPD_NUMBER_QUERY_KEY });
      toast.error(error.message || "Failed to create visit", { title: "Visit not created" });
    },
  });

  return (
    <Stack component="form" onSubmit={submitVisit}>
      {hasActiveAdmission && (
        <Alert tone="warning" icon={<IconAlertTriangle size={16} />}>
          This patient has an active IPD admission. A new OPD visit can't be created while admitted
          — use the admission's encounter (or discharge first).
        </Alert>
      )}
      <Controller
        control={control}
        name="visit_type"
        render={({ field }) => (
          <Select
            label="Visit Type"
            data={OPD_VISIT_TYPE_OPTIONS}
            value={field.value}
            onChange={(value) => {
              const nextValue = value ?? "walk_in";
              field.onChange(nextValue);
              if (nextValue !== "camp") setValue("camp_id", null, { shouldValidate: true });
              if (nextValue === "emergency") setValue("facility_id", null);
            }}
            error={errors.visit_type?.message}
            required
          />
        )}
      />
      {visitType === "camp" && (
        <Controller
          control={control}
          name="camp_id"
          render={({ field }) => (
            <Select
              label="Camp"
              placeholder="Select active camp"
              data={camps.options}
              value={field.value ?? null}
              onChange={(value) => field.onChange(value ?? null)}
              error={
                errors.camp_id?.message ??
                (camps.failed ? "The camp list did not load. Try again." : undefined)
              }
              searchable
              required
            />
          )}
        />
      )}
      <Controller
        control={control}
        name="patient_id"
        render={({ field }) => (
          <PatientSearchSelect
            value={field.value}
            onChange={(value) => {
              field.onChange(value);
              setOpdEntry({});
              void prefillFromLastVisit(value);
            }}
            error={errors.patient_id?.message}
            required
            withSearchBy
            locked={Boolean(initialPatientId)}
          />
        )}
      />
      {selectedPatientId && <LastVisitHint visit={lastVisit.data} isError={lastVisit.isError} />}
      <VisitOpdNumberField patientId={selectedPatientId} entry={opdEntry} onChange={setOpdEntry} />
      <VisitFacilityField
        control={control}
        visitType={visitType}
        options={facilityOptions}
        unavailable={facilityUnavailable}
        error={errors.facility_id?.message}
      />
      {!soleDepartment && (
        <Controller
          control={control}
          name="department_id"
          render={({ field }) => (
            <Select
              label="Department"
              placeholder="Select department"
              data={departmentOptions}
              value={field.value ?? ""}
              onChange={(value) => field.onChange(value || null)}
              error={errors.department_id?.message ?? unavailable}
              searchable
              required
            />
          )}
        />
      )}
      <Controller
        control={control}
        name="doctor_id"
        render={({ field }) => (
          <DoctorSearchSelect
            value={field.value ?? ""}
            onChange={(value) => field.onChange(value || null)}
          />
        )}
      />
      <Controller
        control={control}
        name="chief_complaint"
        render={({ field }) => (
          <Textarea
            label="Chief complaint"
            placeholder="What brought the patient in today"
            description="In the patient's own words — the doctor sees this before calling them."
            autosize
            minRows={2}
            {...field}
          />
        )}
      />
      <Controller
        control={control}
        name="notes"
        render={({ field }) => <Textarea label="Notes" placeholder="Visit notes" {...field} />}
      />
      <Group justify="flex-end">
        <Button tone="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          tone="primary"
          type="submit"
          loading={createMutation.isPending}
          disabled={hasActiveAdmission}
        >
          Create Visit
        </Button>
      </Group>
    </Stack>
  );
}
