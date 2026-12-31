/**
 * Shared 60-Second Clinic / Hospital Signup form powered by React Hook Form + Zod 4.
 * Provisions a live isolated PostgreSQL tenant when a cloud password is provided and
 * immediately transitions the clinic straight into its operational dashboard.
 */
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Button,
  Group,
  PasswordInput,
  Select,
  SimpleGrid,
  Stack,
  TextInput,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconArrowRight,
  IconBuildingHospital,
  IconCheck,
  IconCloudCheck,
} from "@tabler/icons-react";
import { useCallback, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import {
  COUNTRY_PACKS,
  type CountryCode,
  SPECIALTY_PACKS,
  type SpecialtySystem,
} from "../data/packs";
import { registerClinicOnServer, signInToServer } from "../services/auth.service";
import { enablePublicBooking, pushClinicSnapshot } from "../services/sync.service";
import { useClinicStore } from "../store/clinicStore";
import { TurnstileBox } from "./TurnstileBox";

const signupSchema = z.object({
  hospitalName: z.string().min(2, "Enter clinic or hospital name"),
  hospitalType: z.enum(["standalone_clinic", "polyclinic", "general_hospital"]),
  doctorName: z.string().min(2, "Enter lead doctor or admin name"),
  adminEmail: z.string().email("Enter a valid admin email"),
  country: z.enum(["IN", "LK", "AE", "SA", "SG", "GB"]),
  specialty: z.enum([
    "allopathy",
    "ayurveda",
    "siddha",
    "homeopathy",
    "unani",
    "dental",
    "pediatrics",
    "obgyn",
  ]),
  server: z.string().url("Enter a valid HTTPS server URL"),
  password: z.string().optional(),
});

type SignupValues = z.infer<typeof signupSchema>;

export interface ClinicSignupFormProps {
  onComplete: () => void;
  onCancel?: () => void;
  submitLabel?: string;
  showServerField?: boolean;
}

/** Builds a clean uppercase hospital code from a clinic name. */
function deriveHospitalCode(hospitalName: string): string {
  return (
    hospitalName
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 12) || "CLINIC1"
  );
}

/** Builds a safe admin username from an email address. */
function deriveAdminUsername(email: string): string {
  return (
    (email.split("@")[0] ?? "")
      .replace(/[^a-zA-Z0-9_]/g, "")
      .toLowerCase()
      .slice(0, 24) || "clinic_admin"
  );
}

/** Reusable hospital/clinic registration form that lands directly on the clinic dashboard. */
export function ClinicSignupForm({
  onComplete,
  onCancel,
  submitLabel = "Launch Clinic Dashboard",
  showServerField = false,
}: ClinicSignupFormProps) {
  const clinic = useClinicStore((s) => s.clinic);
  const updateClinic = useClinicStore((s) => s.updateClinic);
  const applySpecialtyPack = useClinicStore((s) => s.applySpecialtyPack);
  const clearDemoData = useClinicStore((s) => s.clearDemoData);
  const [statusMsg, setStatusMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const handleTurnstileToken = useCallback((tok: string) => setTurnstileToken(tok), []);

  const form = useForm<SignupValues>({
    resolver: zodResolver(signupSchema),
    defaultValues: {
      hospitalName: "",
      hospitalType: "standalone_clinic",
      doctorName: "",
      adminEmail: "",
      country: clinic.country,
      specialty: clinic.specialty,
      server: clinic.server || "https://api.docta.lk",
      password: "",
    },
  });

  /** Saves clinic profile, provisions cloud tenant if password given, and opens dashboard. */
  async function handleSignup(values: SignupValues) {
    setBusy(true);
    setStatusMsg("");
    const code = deriveHospitalCode(values.hospitalName);
    const username = deriveAdminUsername(values.adminEmail);
    const cleanServer = values.server.trim().replace(/\/+$/, "");
    const pack = COUNTRY_PACKS[values.country as CountryCode];

    updateClinic({
      name: values.hospitalName.trim(),
      code,
      doctor: values.doctorName.trim(),
      server: cleanServer,
      country: values.country as CountryCode,
      consultFee: Number(pack.defaultFee),
      taxRate: Number(pack.defaultTax),
      payModes: pack.payModes,
    });
    applySpecialtyPack(values.specialty as SpecialtySystem);
    clearDemoData();

    const password = values.password?.trim() ?? "";
    if (password.length >= 12) {
      try {
        const res = await registerClinicOnServer(cleanServer, {
          hospitalName: values.hospitalName.trim(),
          hospitalCode: code,
          hospitalType: values.hospitalType,
          adminUsername: username,
          adminEmail: values.adminEmail.trim(),
          adminPassword: password,
          adminFullName: values.doctorName.trim(),
          countryCode: values.country,
          specialtySystem: values.specialty,
        });
        updateClinic({ liveConnectedServer: cleanServer });
        let syncWarning: string | null = null;
        try {
          await signInToServer(cleanServer, username, password, code, turnstileToken);
          await enablePublicBooking(cleanServer);
          const s = useClinicStore.getState();
          await pushClinicSnapshot(cleanServer, {
            updatedAt: new Date().toISOString(),
            clinic: s.clinic,
            visits: s.visits,
            caseSheets: s.caseSheets,
            pharmacy: s.pharmacy,
            labs: s.labs,
            beds: s.beds,
            callbacks: s.callbacks,
            catalogMeds: s.catalogMeds,
            catalogLabs: s.catalogLabs,
            offerings: s.offerings,
            bills: s.bills,
          });
        } catch (syncErr) {
          syncWarning = syncErr instanceof Error ? syncErr.message : "Initial sync incomplete";
        }
        notifications.show({
          title: syncWarning
            ? `${values.hospitalName.trim()} created — sync needs retry`
            : `${values.hospitalName.trim()} is live`,
          message: syncWarning
            ? `Cloud clinic (${res.tenant_id.slice(0, 8)}) was created, but initial sign-in/sync failed (${syncWarning}). Use Sync in the dashboard to retry.`
            : `Isolated cloud tenant (${res.tenant_id.slice(0, 8)}) provisioned with live sync & EasyBook.`,
          color: syncWarning ? "orange" : "green",
          icon: <IconCloudCheck size={16} />,
        });
        setBusy(false);
        onComplete();
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Server unreachable";
        setStatusMsg(`Opening local workspace while cloud API sync retries (${msg}).`);
        notifications.show({
          title: `${values.hospitalName.trim()} workspace ready`,
          message: `Opened dashboard in local mode (${msg}).`,
          color: "blue",
          icon: <IconCheck size={16} />,
        });
        setBusy(false);
        onComplete();
        return;
      }
    }

    notifications.show({
      title: `Welcome to ${values.hospitalName.trim()}`,
      message: `${pack.name} · ${SPECIALTY_PACKS[values.specialty as SpecialtySystem].title} dashboard is ready.`,
      color: "green",
      icon: <IconCheck size={16} />,
    });
    setBusy(false);
    onComplete();
  }

  const countryOptions = Object.values(COUNTRY_PACKS).map((p) => ({
    value: p.code,
    label: `${p.name} (${p.currency} ${p.symbol.trim()} · ${p.taxLabel})`,
  }));
  const specialtyOptions = Object.values(SPECIALTY_PACKS).map((s) => ({
    value: s.key,
    label: s.title,
  }));

  return (
    <form onSubmit={form.handleSubmit(handleSignup)}>
      <Stack gap="sm">
        {statusMsg && (
          <Alert color="blue" variant="light">
            {statusMsg}
          </Alert>
        )}
        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
          <TextInput
            label="Clinic / Hospital Name"
            placeholder="e.g. City Care Clinic"
            withAsterisk
            {...form.register("hospitalName")}
            error={form.formState.errors.hospitalName?.message}
          />
          <Controller
            control={form.control}
            name="hospitalType"
            render={({ field }) => (
              <Select
                label="Facility Type"
                data={[
                  { value: "standalone_clinic", label: "Standalone Clinic / Telehealth" },
                  { value: "polyclinic", label: "Polyclinic / Day-Care Center" },
                  { value: "general_hospital", label: "General / Multi-Specialty Hospital" },
                ]}
                value={field.value}
                onChange={(v) => field.onChange(v ?? "standalone_clinic")}
              />
            )}
          />
          <TextInput
            label="Lead Doctor / Admin Name"
            placeholder="e.g. Dr. Kavitha R., MD"
            withAsterisk
            {...form.register("doctorName")}
            error={form.formState.errors.doctorName?.message}
          />
          <TextInput
            label="Admin Email"
            placeholder="admin@clinic.in"
            withAsterisk
            {...form.register("adminEmail")}
            error={form.formState.errors.adminEmail?.message}
          />
          <Controller
            control={form.control}
            name="country"
            render={({ field }) => (
              <Select
                label="Country Pack"
                data={countryOptions}
                value={field.value}
                onChange={(v) => field.onChange(v ?? "IN")}
              />
            )}
          />
          <Controller
            control={form.control}
            name="specialty"
            render={({ field }) => (
              <Select
                label="Medical System"
                data={specialtyOptions}
                value={field.value}
                onChange={(v) => field.onChange(v ?? "allopathy")}
              />
            )}
          />
          {showServerField && (
            <TextInput
              label="Cloud API Server"
              {...form.register("server")}
              error={form.formState.errors.server?.message}
            />
          )}
          <PasswordInput
            label="Cloud Password (optional · 12+ chars)"
            placeholder="12+ chars for isolated cloud PostgreSQL"
            {...form.register("password")}
          />
        </SimpleGrid>

        <TurnstileBox
          serverBase={clinic.server || "https://api.docta.lk"}
          action="his_login"
          onToken={handleTurnstileToken}
        />

        <Group justify="flex-end" mt="xs">
          {onCancel && (
            <Button variant="default" onClick={onCancel}>
              Cancel
            </Button>
          )}
          <Button
            type="submit"
            loading={busy}
            leftSection={<IconBuildingHospital size={16} />}
            rightSection={<IconArrowRight size={16} />}
          >
            {submitLabel}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
