/**
 * Admin: doctor profile directory and signature credential management.
 *
 * Doctor masters are credential records, not just user rows: council
 * registration, qualification, specialty, privileges, and signing readiness all
 * need to be visible before a doctor signs clinical records.
 */

import { zodResolver } from "@hookform/resolvers/zod";
import {
  Avatar,
  Card,
  Divider,
  Group,
  Loader,
  Modal,
  MultiSelect,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  TextInput,
  Tooltip,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import type { DoctorProfileFormInput, LinkedDoctorUserFormInput } from "@medbrains/schemas";
import { doctorProfileFormSchema, linkedDoctorUserFormSchema } from "@medbrains/schemas";
import { useHasPermission } from "@medbrains/stores";
import type {
  CreateDoctorRequest,
  DoctorProfile,
  SetupUser,
  SignatureCredential,
} from "@medbrains/types";
import { P } from "@medbrains/types";
import {
  IconAlertTriangle,
  IconCircleCheck,
  IconId,
  IconKey,
  IconPlus,
  IconSignature,
  IconStethoscope,
  IconUserCog,
} from "@tabler/icons-react";
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { DoctorHprModal, HPR_COVERAGE_KEY } from "@/components/admin/DoctorHprModal";
import { DoctorRegistrationModal } from "@/components/admin/DoctorRegistrationModal";
import { HprCoveragePanel } from "@/components/admin/HprCoveragePanel";
import { PageHeader } from "@/components/PageHeader";
import { Alert, Badge, type BadgeTone, Button, NewPasswordField } from "@/components/ui";
import { usePacedQueryValue } from "@/hooks/usePacedQueryValue";
import { useRequirePermission } from "@/hooks/useRequirePermission";
import { abdmRegistryService } from "@/services/abdmRegistry.service";
import { adminDoctorsService } from "@/services/adminDoctors.service";

export function AdminDoctorsPage() {
  useRequirePermission(P.ADMIN.DOCTORS.LIST);

  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const pacedSearch = usePacedQueryValue(search.trim(), 350);
  const [createOpen, createHandlers] = useDisclosure(false);
  const [credentialDoctor, setCredentialDoctor] = useState<DoctorProfile | null>(null);
  const canManageHpr = useHasPermission(P.ABDM.HPR.MANAGE);
  const [hprDoctor, setHprDoctor] = useState<DoctorProfile | null>(null);
  const canUpdateDoctor = useHasPermission(P.ADMIN.DOCTORS.UPDATE);
  const [registrationDoctor, setRegistrationDoctor] = useState<DoctorProfile | null>(null);
  const hprCoverage = useQuery({
    queryKey: HPR_COVERAGE_KEY,
    queryFn: () => abdmRegistryService.getHprCoverage(),
    enabled: canManageHpr,
  });

  const { data: doctors = [], isLoading } = useQuery({
    queryKey: ["admin-doctors", pacedSearch],
    queryFn: () =>
      adminDoctorsService.listDoctors({ search: pacedSearch || undefined, limit: 200 }),
  });

  const { data: credentials = [], isLoading: credentialsLoading } = useQuery({
    queryKey: ["sig-credentials", "all"],
    queryFn: () => adminDoctorsService.listSignatureCredentials({ include_revoked: true }),
  });

  const activeDefaultsByDoctor = useMemo(() => {
    const map = new Map<string, SignatureCredential>();
    const now = Date.now();
    for (const credential of credentials) {
      if (credential.revoked_at) continue;
      if (credential.valid_until && new Date(credential.valid_until).getTime() <= now) continue;
      if (credential.is_default) map.set(credential.doctor_user_id, credential);
    }
    return map;
  }, [credentials]);

  const activeCountsByDoctor = useMemo(() => {
    const map = new Map<string, number>();
    for (const credential of credentials) {
      if (credential.revoked_at) continue;
      map.set(credential.doctor_user_id, (map.get(credential.doctor_user_id) ?? 0) + 1);
    }
    return map;
  }, [credentials]);

  const activeDoctorCount = doctors.filter((doctor) => doctor.is_active).length;
  const readyToSignCount = doctors.filter((doctor) =>
    activeDefaultsByDoctor.has(doctor.user_id),
  ).length;
  const signingBlockedCount = Math.max(doctors.length - readyToSignCount, 0);
  const registrationMissingCount = doctors.filter(isRegistrationMissing).length;

  const create = useMutation({
    mutationFn: (data: CreateDoctorRequest) => adminDoctorsService.createDoctor(data),
    onSuccess: () => {
      notifications.show({
        title: "Doctor profile created",
        message: "Profile saved. Issue a signing credential before clinical sign-off.",
        color: "success",
      });
      void queryClient.invalidateQueries({ queryKey: ["admin-doctors"] });
      createHandlers.close();
    },
    onError: (err: Error) =>
      notifications.show({ title: "Create failed", message: err.message, color: "danger" }),
  });

  return (
    <div>
      <PageHeader
        title="Doctors"
        subtitle="Registration, clinical privileges, and signature readiness"
        icon={<IconUserCog size={20} stroke={1.5} />}
        actions={
          <Group gap="xs">
            <TextInput
              size="xs"
              placeholder="Search doctor, MCI, council..."
              value={search}
              onChange={(e) => setSearch(e.currentTarget.value)}
              style={{ minWidth: 260 }}
            />
            <Button
              tone="primary"
              size="xs"
              leftSection={<IconPlus size={14} />}
              onClick={createHandlers.open}
            >
              Add doctor
            </Button>
          </Group>
        }
      />

      <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }} spacing="sm" mb="md">
        <MetricCard label="Active doctors" value={activeDoctorCount} tone="primary" />
        <MetricCard label="Ready to sign" value={readyToSignCount} tone="success" />
        <MetricCard label="Credential missing" value={signingBlockedCount} tone="warning" />
        <MetricCard label="Registration missing" value={registrationMissingCount} tone="warning" />
      </SimpleGrid>

      {canManageHpr && <HprCoveragePanel />}

      {signingBlockedCount > 0 && (
        <Alert tone="warning" icon={<IconAlertTriangle size={16} />} mb="md">
          <Text size="sm">
            A doctor cannot sign prescriptions, lab reports, radiology reports, certificates, or
            discharge summaries until an active default signature credential is issued.
          </Text>
        </Alert>
      )}

      {isLoading && (
        <Card withBorder>
          <Group justify="center" py="xl">
            <Loader size="sm" />
            <Text size="sm" c="dimmed">
              Loading doctor profiles...
            </Text>
          </Group>
        </Card>
      )}

      {!isLoading && doctors.length === 0 && (
        <Card withBorder>
          <Text size="sm" c="dimmed" ta="center" py="xl">
            No doctors found.
          </Text>
        </Card>
      )}

      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
        {doctors.map((doctor) => {
          const defaultCredential = activeDefaultsByDoctor.get(doctor.user_id);
          const activeCredentialCount = activeCountsByDoctor.get(doctor.user_id) ?? 0;
          return (
            <DoctorProfileCard
              key={doctor.id}
              doctor={doctor}
              credentialsLoading={credentialsLoading}
              hasDefaultCredential={Boolean(defaultCredential)}
              activeCredentialCount={activeCredentialCount}
              onOpenCredentials={() => setCredentialDoctor(doctor)}
              onOpenHpr={canManageHpr ? () => setHprDoctor(doctor) : undefined}
              onEditRegistration={canUpdateDoctor ? () => setRegistrationDoctor(doctor) : undefined}
            />
          );
        })}
      </SimpleGrid>

      {createOpen && (
        <CreateDoctorModal
          opened={createOpen}
          onClose={createHandlers.close}
          onSubmit={(data) => create.mutate(data)}
          submitting={create.isPending}
          existingDoctors={doctors}
          onUserCreated={(user) =>
            openCreatedProfile(queryClient, user).then((profile) => {
              if (profile && canUpdateDoctor) {
                createHandlers.close();
                setRegistrationDoctor(profile);
              }
              return Boolean(profile && canUpdateDoctor);
            })
          }
        />
      )}

      {credentialDoctor && (
        <CredentialsModal doctor={credentialDoctor} onClose={() => setCredentialDoctor(null)} />
      )}

      {registrationDoctor && (
        <DoctorRegistrationModal
          doctor={registrationDoctor}
          onClose={() => setRegistrationDoctor(null)}
        />
      )}

      {hprDoctor && (
        <DoctorHprModal
          doctor={hprDoctor}
          registryConfigured={hprCoverage.data?.registry_configured ?? false}
          onClose={() => setHprDoctor(null)}
        />
      )}
    </div>
  );
}

function DoctorProfileCard({
  doctor,
  credentialsLoading,
  hasDefaultCredential,
  activeCredentialCount,
  onOpenCredentials,
  onOpenHpr,
  onEditRegistration,
}: {
  doctor: DoctorProfile;
  credentialsLoading: boolean;
  hasDefaultCredential: boolean;
  activeCredentialCount: number;
  onOpenCredentials: () => void;
  /** Present only for holders of `abdm.hpr.manage`. */
  onOpenHpr?: () => void;
  /** Present only for holders of `admin.doctors.update`. */
  onEditRegistration?: () => void;
}) {
  const displayName = `${doctor.prefix ? `${doctor.prefix} ` : ""}${doctor.display_name}`;

  return (
    <Card withBorder padding="md">
      <Stack gap="md">
        <Group align="flex-start" justify="space-between" wrap="nowrap">
          <Group align="flex-start" wrap="nowrap">
            <Avatar color="primary" radius="xl">
              {initials(doctor.display_name)}
            </Avatar>
            <Stack gap={4}>
              <Group gap="xs">
                <Text fw={700} size="md">
                  {displayName}
                </Text>
                {!doctor.is_active && (
                  <Badge tone="danger" size="xs">
                    Inactive
                  </Badge>
                )}
              </Group>
              <Text size="sm" c="dimmed">
                {doctor.qualification_string || "Qualification not recorded"}
              </Text>
              <Group gap={4}>
                {doctor.is_visiting ? (
                  <Badge size="xs" tone="warning">
                    Visiting
                  </Badge>
                ) : (
                  <Badge size="xs" tone="primary">
                    Full-time
                  </Badge>
                )}
                {doctor.subspecialty && <Badge size="xs">{doctor.subspecialty}</Badge>}
                {doctor.years_experience !== null && (
                  <Badge size="xs">{doctor.years_experience} yrs</Badge>
                )}
              </Group>
            </Stack>
          </Group>

          <Tooltip label="Credential audit">
            <Button
              tone="ghost"
              size="xs"
              leftSection={<IconKey size={14} />}
              onClick={onOpenCredentials}
            >
              Audit
            </Button>
          </Tooltip>
        </Group>

        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
          <ProfileFact label="MCI / NMC" value={doctor.mci_number} />
          <ProfileFact label="State council" value={doctor.state_council_number} />
          <ProfileFact label="Council name" value={doctor.state_council_name} />
          <ProfileFact
            label="HPR ID (ABDM)"
            value={
              doctor.hpr_id &&
              `${doctor.hpr_id} · ${doctor.hpr_verified_at ? "verified" : "not verified"}`
            }
          />
          <ProfileFact
            label="Registration valid until"
            value={
              doctor.registration_valid_until
                ? new Date(doctor.registration_valid_until).toLocaleDateString()
                : null
            }
          />
        </SimpleGrid>

        <Divider />

        <Group align="flex-start" justify="space-between">
          <Stack gap={4}>
            <Text size="xs" c="dimmed" fw={600}>
              Clinical authority
            </Text>
            <Group gap={4}>
              {doctor.can_prescribe_schedule_x && <Badge size="xs">Schedule X</Badge>}
              {doctor.can_perform_surgery && <Badge size="xs">Surgery</Badge>}
              {doctor.can_sign_mlc && (
                <Badge size="xs" tone="danger">
                  MLC
                </Badge>
              )}
              {doctor.can_sign_death_certificate && (
                <Badge size="xs" tone="danger">
                  Death certificate
                </Badge>
              )}
              {!doctor.can_prescribe_schedule_x &&
                !doctor.can_perform_surgery &&
                !doctor.can_sign_mlc &&
                !doctor.can_sign_death_certificate && (
                  <Badge size="xs">Standard clinical signing</Badge>
                )}
            </Group>
          </Stack>

          <CredentialStatus
            loading={credentialsLoading}
            hasDefault={hasDefaultCredential}
            activeCount={activeCredentialCount}
          />
        </Group>

        {!hasDefaultCredential && (
          <Button
            tone="secondary"
            leftSection={<IconSignature size={14} />}
            onClick={onOpenCredentials}
          >
            Set up signature
          </Button>
        )}

        {onEditRegistration && (
          <Button
            tone={isRegistrationMissing(doctor) ? "secondary" : "ghost"}
            leftSection={<IconId size={16} />}
            onClick={onEditRegistration}
          >
            {isRegistrationMissing(doctor) ? "Add registration" : "Edit registration"}
          </Button>
        )}

        {onOpenHpr && (
          <Button tone="ghost" leftSection={<IconId size={16} />} onClick={onOpenHpr}>
            {doctor.hpr_id ? "HPR ID" : "Add HPR ID"}
          </Button>
        )}
      </Stack>
    </Card>
  );
}

function MetricCard({ label, value, tone }: { label: string; value: number; tone: BadgeTone }) {
  return (
    <Card withBorder padding="sm">
      <Group justify="space-between">
        <Stack gap={0}>
          <Text size="xs" c="dimmed">
            {label}
          </Text>
          <Text size="xl" fw={700}>
            {value}
          </Text>
        </Stack>
        <Badge tone={tone}>Doctors</Badge>
      </Group>
    </Card>
  );
}

function ProfileFact({ label, value }: { label: string; value?: string | null }) {
  return (
    <Stack gap={1}>
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text size="sm" fw={500}>
        {value || "-"}
      </Text>
    </Stack>
  );
}

function CredentialStatus({
  loading,
  hasDefault,
  activeCount,
}: {
  loading: boolean;
  hasDefault: boolean;
  activeCount: number;
}) {
  if (loading) {
    return (
      <Group gap="xs">
        <Loader size="xs" />
        <Text size="xs" c="dimmed">
          Checking credential...
        </Text>
      </Group>
    );
  }

  if (hasDefault) {
    return (
      <Stack gap={2} align="flex-end">
        <Badge size="sm" tone="success" leftSection={<IconCircleCheck size={12} />}>
          Ready to sign
        </Badge>
        <Text size="xs" c="dimmed">
          {activeCount} active credential{activeCount === 1 ? "" : "s"}
        </Text>
      </Stack>
    );
  }

  return (
    <Stack gap={2} align="flex-end">
      <Badge size="sm" tone="warning" leftSection={<IconAlertTriangle size={12} />}>
        Credential missing
      </Badge>
      <Text size="xs" c="dimmed">
        Signing blocked
      </Text>
    </Stack>
  );
}

/** No NMC/MCI and no state council number: the doctor cannot be verified. */
function isRegistrationMissing(doctor: DoctorProfile): boolean {
  return !doctor.mci_number?.trim() && !doctor.state_council_number?.trim();
}

function initials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

/**
 * The profile the database made for a doctor user just created (the users
 * trigger copies name, qualification and registration number into it), or
 * null when it cannot be found. The list is refreshed on the way.
 */
async function openCreatedProfile(
  queryClient: QueryClient,
  user: SetupUser,
): Promise<DoctorProfile | null> {
  await queryClient.invalidateQueries({ queryKey: ["admin-doctors"] });
  const found = await queryClient.fetchQuery({
    queryKey: ["admin-doctors", "created", user.id],
    queryFn: () =>
      adminDoctorsService.listDoctors({ search: user.full_name || undefined, limit: 200 }),
  });
  return found.find((doctor) => doctor.user_id === user.id) ?? null;
}

function CreateDoctorModal({
  opened,
  onClose,
  onSubmit,
  submitting,
  existingDoctors,
  onUserCreated,
}: {
  opened: boolean;
  onClose: () => void;
  onSubmit: (data: CreateDoctorRequest) => void;
  submitting: boolean;
  existingDoctors: DoctorProfile[];
  /** Opens the new user's own profile; resolves false when it could not. */
  onUserCreated: (user: SetupUser) => Promise<boolean>;
}) {
  const queryClient = useQueryClient();
  const [createUserOpen, createUserHandlers] = useDisclosure(false);
  const {
    control,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<DoctorProfileFormInput>({
    resolver: zodResolver(doctorProfileFormSchema),
    defaultValues: {
      user_id: null,
      prefix: "Dr.",
      display_name: "",
      qualification_string: "",
      mci_number: "",
      state_council_number: "",
      state_council_name: "",
      subspecialty: "",
      years_experience: "",
      is_visiting: false,
      can_sign_mlc: false,
      can_perform_surgery: false,
    },
    mode: "onTouched",
  });
  const userId = watch("user_id");

  const { data: users = [], isLoading: usersLoading } = useQuery({
    queryKey: ["setup-users", "doctor-picker"],
    queryFn: () => adminDoctorsService.listSetupUsers(),
    enabled: opened,
  });

  const linkedUserIds = useMemo(
    () => new Set(existingDoctors.map((doctor) => doctor.user_id)),
    [existingDoctors],
  );

  const doctorUserOptions = useMemo(
    () =>
      users
        .filter((user) => user.role === "doctor" && user.is_active)
        .map((user) => {
          const alreadyLinked = linkedUserIds.has(user.id) && user.id !== userId;
          return {
            value: user.id,
            label: `${user.full_name || user.username} (${user.username})${
              alreadyLinked ? " - profile exists" : ""
            }`,
            disabled: alreadyLinked,
          };
        }),
    [linkedUserIds, userId, users],
  );

  const applySelectedUser = (user: SetupUser) => {
    setValue("user_id", user.id, { shouldDirty: true, shouldValidate: true });
    setValue("display_name", user.full_name || user.username, {
      shouldDirty: true,
      shouldValidate: true,
    });
    setValue("qualification_string", user.qualification ?? "", { shouldDirty: true });
    setValue("mci_number", user.medical_registration_number ?? "", { shouldDirty: true });
    setValue("subspecialty", user.specialization ?? "", { shouldDirty: true });
  };

  const handleUserSelect = (value: string | null) => {
    setValue("user_id", value, { shouldDirty: true, shouldValidate: true });
    const selectedUser = users.find((user) => user.id === value);
    if (selectedUser) applySelectedUser(selectedUser);
  };

  const submitProfile = handleSubmit((values) => {
    onSubmit({
      user_id: values.user_id ?? "",
      prefix: values.prefix || null,
      display_name: values.display_name.trim(),
      qualification_string: values.qualification_string.trim() || null,
      mci_number: values.mci_number.trim() || null,
      state_council_number: values.state_council_number.trim() || null,
      state_council_name: values.state_council_name.trim() || null,
      subspecialty: values.subspecialty.trim() || null,
      years_experience: values.years_experience ? Number(values.years_experience) : null,
      is_visiting: values.is_visiting,
      is_full_time: !values.is_visiting,
      can_sign_mlc: values.can_sign_mlc,
      can_perform_surgery: values.can_perform_surgery,
    });
  });

  return (
    <>
      <Modal opened={opened} onClose={onClose} title="Add doctor profile" size="lg">
        <Stack gap="sm">
          <Alert tone="info" icon={<IconStethoscope size={16} />}>
            <Text size="sm">
              Create or select the doctor login account first, then record council registration,
              unit, privileges, and signature readiness.
            </Text>
          </Alert>
          <Group align="flex-end" wrap="nowrap">
            <Controller
              control={control}
              name="user_id"
              render={() => (
                <Select
                  label="Linked doctor user"
                  placeholder="Search by doctor name or username"
                  data={doctorUserOptions}
                  value={userId}
                  onChange={handleUserSelect}
                  searchable
                  clearable
                  required
                  description="Doctor users with an existing profile are shown but disabled."
                  rightSection={usersLoading ? <Loader size="xs" /> : undefined}
                  style={{ flex: 1 }}
                  error={errors.user_id?.message}
                />
              )}
            />
            <Button
              tone="secondary"
              leftSection={<IconPlus size={14} />}
              onClick={createUserHandlers.open}
            >
              Create user
            </Button>
          </Group>
          {doctorUserOptions.length === 0 && !usersLoading && (
            <Text size="xs" c="dimmed">
              No available doctor users. Create a user first, then continue this profile.
            </Text>
          )}
          <Group grow>
            <Controller
              control={control}
              name="prefix"
              render={({ field }) => (
                <TextInput label="Prefix" value={field.value} onChange={field.onChange} />
              )}
            />
            <Controller
              control={control}
              name="display_name"
              render={({ field }) => (
                <TextInput
                  label="Display name"
                  placeholder="Ravi Menon"
                  value={field.value}
                  onChange={field.onChange}
                  error={errors.display_name?.message}
                  required
                />
              )}
            />
          </Group>
          <Controller
            control={control}
            name="qualification_string"
            render={({ field }) => (
              <TextInput
                label="Qualification"
                placeholder="MBBS, MD General Medicine"
                value={field.value}
                onChange={field.onChange}
              />
            )}
          />
          <Group grow>
            <Controller
              control={control}
              name="mci_number"
              render={({ field }) => (
                <TextInput label="MCI / NMC number" value={field.value} onChange={field.onChange} />
              )}
            />
            <Controller
              control={control}
              name="state_council_number"
              render={({ field }) => (
                <TextInput
                  label="State council number"
                  value={field.value}
                  onChange={field.onChange}
                />
              )}
            />
          </Group>
          <Group grow>
            <Controller
              control={control}
              name="state_council_name"
              render={({ field }) => (
                <TextInput
                  label="State council name"
                  value={field.value}
                  onChange={field.onChange}
                />
              )}
            />
            <Controller
              control={control}
              name="subspecialty"
              render={({ field }) => (
                <TextInput
                  label="Specialty / unit"
                  placeholder="General Medicine"
                  value={field.value}
                  onChange={field.onChange}
                />
              )}
            />
          </Group>
          <Group grow>
            <Controller
              control={control}
              name="years_experience"
              render={({ field }) => (
                <TextInput
                  label="Years experience"
                  value={field.value}
                  onChange={field.onChange}
                  error={errors.years_experience?.message}
                />
              )}
            />
            <Controller
              control={control}
              name="is_visiting"
              render={({ field }) => (
                <Switch
                  label="Visiting consultant"
                  checked={field.value}
                  onChange={(e) => field.onChange(e.currentTarget.checked)}
                />
              )}
            />
          </Group>
          <Group>
            <Controller
              control={control}
              name="can_sign_mlc"
              render={({ field }) => (
                <Switch
                  label="Can sign MLC"
                  checked={field.value}
                  onChange={(e) => field.onChange(e.currentTarget.checked)}
                />
              )}
            />
            <Controller
              control={control}
              name="can_perform_surgery"
              render={({ field }) => (
                <Switch
                  label="Can perform surgery"
                  checked={field.value}
                  onChange={(e) => field.onChange(e.currentTarget.checked)}
                />
              )}
            />
          </Group>
          <Group justify="flex-end">
            <Button tone="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button tone="primary" loading={submitting} onClick={() => void submitProfile()}>
              Create profile
            </Button>
          </Group>
        </Stack>
      </Modal>

      <CreateLinkedDoctorUserModal
        opened={createUserOpen}
        onClose={createUserHandlers.close}
        onCreated={(user) => {
          void queryClient.invalidateQueries({ queryKey: ["setup-users"] });
          void onUserCreated(user).then(
            (opened) => opened || applySelectedUser(user),
            () => applySelectedUser(user),
          );
        }}
      />
    </>
  );
}

function CreateLinkedDoctorUserModal({
  opened,
  onClose,
  onCreated,
}: {
  opened: boolean;
  onClose: () => void;
  onCreated: (user: SetupUser) => void;
}) {
  const queryClient = useQueryClient();
  const {
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<LinkedDoctorUserFormInput>({
    resolver: zodResolver(linkedDoctorUserFormSchema),
    defaultValues: {
      full_name: "",
      username: "",
      email: "",
      password: "",
      department_ids: [],
      specialization: "",
      medical_registration_number: "",
      qualification: "",
    },
    mode: "onTouched",
  });

  const { data: departments = [], isLoading: departmentsLoading } = useQuery({
    queryKey: ["setup", "departments", "doctor-create"],
    queryFn: () => adminDoctorsService.listDepartments(),
    enabled: opened,
  });

  const handleClose = () => {
    reset();
    onClose();
  };

  const createUser = useMutation({
    mutationFn: (values: LinkedDoctorUserFormInput) =>
      adminDoctorsService.createSetupUser({
        full_name: values.full_name.trim(),
        username: values.username.trim(),
        email: values.email.trim(),
        password: values.password,
        role: "doctor",
        department_ids: values.department_ids.length > 0 ? values.department_ids : undefined,
        specialization: values.specialization.trim() || undefined,
        medical_registration_number: values.medical_registration_number.trim() || undefined,
        qualification: values.qualification.trim() || undefined,
      }),
    onSuccess: (user) => {
      notifications.show({
        title: "Doctor user created",
        message: "Check the registration details next.",
        color: "success",
      });
      void queryClient.invalidateQueries({ queryKey: ["setup-users"] });
      onCreated(user);
      reset();
      onClose();
    },
    onError: (err: Error) =>
      notifications.show({ title: "User create failed", message: err.message, color: "danger" }),
  });

  const submitUser = handleSubmit((values) => {
    createUser.mutate(values);
  });

  return (
    <Modal opened={opened} onClose={handleClose} title="Create doctor user" size="lg">
      <Stack gap="sm">
        <Alert tone="info" icon={<IconUserCog size={16} />}>
          <Text size="sm">
            This creates the login user with the doctor role and its doctor profile, with the
            qualification and registration number typed here. Its registration opens next to check.
          </Text>
        </Alert>
        <Group grow>
          <Controller
            control={control}
            name="full_name"
            render={({ field }) => (
              <TextInput
                label="Full name"
                placeholder="Dr. Ravi Menon"
                value={field.value}
                onChange={field.onChange}
                error={errors.full_name?.message}
                required
              />
            )}
          />
          <Controller
            control={control}
            name="username"
            render={({ field }) => (
              <TextInput
                label="Username"
                placeholder="ravi.menon"
                value={field.value}
                onChange={field.onChange}
                error={errors.username?.message}
                required
              />
            )}
          />
        </Group>
        <Group grow>
          <Controller
            control={control}
            name="email"
            render={({ field }) => (
              <TextInput
                label="Email"
                placeholder="ravi.menon@hospital.local"
                value={field.value}
                onChange={field.onChange}
                error={errors.email?.message}
                required
              />
            )}
          />
          <Controller
            control={control}
            name="password"
            render={({ field }) => (
              <NewPasswordField
                label="Temporary password"
                value={field.value}
                onChange={field.onChange}
                error={errors.password?.message}
                required
              />
            )}
          />
        </Group>
        <Controller
          control={control}
          name="department_ids"
          render={({ field }) => (
            <MultiSelect
              label="Departments / units"
              placeholder={departmentsLoading ? "Loading departments..." : "Select departments"}
              data={departments.map((department) => ({
                value: department.id,
                label: `${department.name} (${department.department_type ?? "department"})`,
              }))}
              value={field.value}
              onChange={field.onChange}
              searchable
              clearable
            />
          )}
        />
        <Group grow>
          <Controller
            control={control}
            name="specialization"
            render={({ field }) => (
              <TextInput
                label="Specialty / unit"
                placeholder="General Medicine"
                value={field.value}
                onChange={field.onChange}
              />
            )}
          />
          <Controller
            control={control}
            name="medical_registration_number"
            render={({ field }) => (
              <TextInput
                label="MCI / NMC registration"
                value={field.value}
                onChange={field.onChange}
              />
            )}
          />
        </Group>
        <Controller
          control={control}
          name="qualification"
          render={({ field }) => (
            <TextInput
              label="Qualification"
              placeholder="MBBS, MD General Medicine"
              value={field.value}
              onChange={field.onChange}
            />
          )}
        />
        <Group justify="flex-end">
          <Button tone="ghost" onClick={handleClose}>
            Cancel
          </Button>
          <Button
            tone="primary"
            loading={createUser.isPending}
            leftSection={<IconPlus size={14} />}
            onClick={() => void submitUser()}
          >
            Create doctor user
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function CredentialsModal({ doctor, onClose }: { doctor: DoctorProfile; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [includeRevoked, setIncludeRevoked] = useState(false);
  const { data: creds = [] } = useQuery({
    queryKey: ["sig-credentials", doctor.user_id, includeRevoked],
    queryFn: () =>
      adminDoctorsService.listSignatureCredentials({
        doctor_user_id: doctor.user_id,
        include_revoked: includeRevoked,
      }),
  });

  const revoke = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      adminDoctorsService.revokeSignatureCredential(id, { reason }),
    onSuccess: () => {
      notifications.show({ title: "Revoked", message: "Credential revoked.", color: "success" });
      void queryClient.invalidateQueries({ queryKey: ["sig-credentials"] });
    },
  });

  return (
    <Modal opened onClose={onClose} title="Signature credentials" size="lg">
      <Stack gap="md">
        <Card withBorder padding="sm">
          <Stack gap="xs">
            <Group justify="space-between">
              <Stack gap={0}>
                <Text size="sm" fw={600}>
                  {doctor.display_name}
                </Text>
                <Text size="xs" c="dimmed">
                  {doctor.mci_number ?? doctor.state_council_number ?? "Registration not recorded"}
                </Text>
              </Stack>
              <Badge
                tone={
                  creds.some((credential) => credential.is_default && !credential.revoked_at)
                    ? "success"
                    : "warning"
                }
              >
                {creds.some((credential) => credential.is_default && !credential.revoked_at)
                  ? "Default credential active"
                  : "No default credential"}
              </Badge>
            </Group>
            <Text size="xs" c="dimmed">
              Each doctor sets up their own signature the first time they sign. You can withdraw one
              that is compromised; the doctor sees your reason and sets a new one.
            </Text>
          </Stack>
        </Card>

        <Group justify="space-between">
          <Text size="sm" fw={600}>
            Credential audit ({creds.length})
          </Text>
          <Switch
            size="xs"
            label="Include revoked"
            checked={includeRevoked}
            onChange={(e) => setIncludeRevoked(e.currentTarget.checked)}
          />
        </Group>

        <Stack gap="xs">
          {creds.map((credential) => (
            <Card key={credential.id} withBorder padding="sm">
              <Group justify="space-between" align="flex-start">
                <Stack gap={4}>
                  <Group gap="xs">
                    <Badge size="xs">{credential.credential_type}</Badge>
                    {credential.is_default && (
                      <Badge size="xs" tone="primary">
                        Default
                      </Badge>
                    )}
                    {credential.revoked_at && (
                      <Badge size="xs" tone="danger">
                        Revoked
                      </Badge>
                    )}
                    <Badge size="xs" variant="outline">
                      {credential.algorithm}
                    </Badge>
                  </Group>
                  <Text size="xs" c="dimmed">
                    Issued {new Date(credential.created_at).toLocaleString()}
                    {credential.valid_until
                      ? `; valid until ${new Date(credential.valid_until).toLocaleString()}`
                      : "; no expiry set"}
                  </Text>
                  {credential.revoked_at && (
                    <Text size="xs" c="red">
                      Revoked {new Date(credential.revoked_at).toLocaleString()}:{" "}
                      {credential.revoked_reason ?? "-"}
                    </Text>
                  )}
                </Stack>
                {!credential.revoked_at && (
                  <Button
                    tone="subtle-danger"
                    size="xs"
                    onClick={() => {
                      const reason = window.prompt(
                        "Reason for withdrawing it? The doctor sees it.",
                      );
                      if (reason) revoke.mutate({ id: credential.id, reason });
                    }}
                  >
                    Revoke
                  </Button>
                )}
              </Group>
            </Card>
          ))}
          {creds.length === 0 && (
            <Text size="sm" c="dimmed" ta="center" py="md">
              No signature yet. The doctor sets one up the first time they sign.
            </Text>
          )}
        </Stack>
      </Stack>
    </Modal>
  );
}
