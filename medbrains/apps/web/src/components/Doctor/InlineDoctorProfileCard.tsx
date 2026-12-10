import { zodResolver } from "@hookform/resolvers/zod";
import { Group, SimpleGrid, Stack, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useAuthStore, useHasPermission } from "@medbrains/stores";
import { P } from "@medbrains/types";
import { IconAlertTriangle, IconCheck, IconStethoscope } from "@tabler/icons-react";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Alert, Button, Card, Input } from "@/components/ui";
import { adminDoctorsService } from "@/services/adminDoctors.service";

const doctorQuickSchema = z.object({
  display_name: z.string().trim().min(2, "Enter the doctor's display name"),
  qualification_string: z.string().trim().optional(),
  mci_number: z
    .string()
    .trim()
    .min(3, "Enter a valid MCI or State Medical Council registration no."),
});

type DoctorQuickForm = z.infer<typeof doctorQuickSchema>;

interface InlineDoctorProfileCardProps {
  /** Called right after the doctor profile is created so signoff review reloads immediately. */
  onCreated: () => void;
}

/**
 * Inline clinician registration setup shown inside SignWorkspace when the
 * signed-in user has no active doctor profile yet. Only users holding
 * `admin.doctors.create` can self-register; others see clear guidance.
 */
export function InlineDoctorProfileCard({ onCreated }: InlineDoctorProfileCardProps) {
  const user = useAuthStore((s) => s.user);
  const canCreateDoctor = useHasPermission(P.ADMIN.DOCTORS_CREATE);

  const form = useForm<DoctorQuickForm>({
    resolver: zodResolver(doctorQuickSchema),
    defaultValues: {
      display_name: user?.full_name ?? "",
      qualification_string: "MBBS",
      mci_number: "",
    },
  });

  const createMutation = useMutation({
    mutationFn: (values: DoctorQuickForm) => {
      if (!user?.id) throw new Error("Sign in again to link your doctor profile.");
      return adminDoctorsService.createDoctor({
        user_id: user.id,
        display_name: values.display_name,
        qualification_string: values.qualification_string || undefined,
        mci_number: values.mci_number,
        is_full_time: true,
      });
    },
    onSuccess: () => {
      notifications.show({
        title: "Doctor profile saved",
        message: "Loading signoff snapshot now.",
        color: "success",
        icon: <IconCheck size={16} />,
      });
      onCreated();
    },
    onError: (err: Error) => {
      notifications.show({
        title: "Could not save doctor profile",
        message: err.message,
        color: "danger",
      });
    },
  });

  if (!canCreateDoctor) {
    return (
      <Alert tone="warning" title="Doctor registration required">
        <Text size="sm">
          Signing a prescription requires an active doctor profile with an MCI or State Medical
          Council registration number. Ask your hospital administrator to add your registration.
        </Text>
      </Alert>
    );
  }

  return (
    <Card withBorder padding="md">
      <form onSubmit={form.handleSubmit((values) => createMutation.mutate(values))} noValidate>
        <Stack gap="sm">
          <Group gap="xs">
            <IconStethoscope size={16} />
            <Text size="sm" fw={600}>
              Step 1 · Link your doctor registration (MCI / State Council)
            </Text>
          </Group>
          <Text size="xs" c="dimmed">
            Required by law before signing prescriptions. Your name and registration number will
            print on signed records.
          </Text>
          <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="sm">
            <Input
              label="Display name"
              placeholder="Dr. Arjun Nair"
              required
              error={form.formState.errors.display_name?.message}
              {...form.register("display_name")}
            />
            <Input
              label="Qualification"
              placeholder="MBBS, MD"
              error={form.formState.errors.qualification_string?.message}
              {...form.register("qualification_string")}
            />
            <Input
              label="MCI / State Council Reg. No."
              placeholder="TNMC-48210"
              required
              error={form.formState.errors.mci_number?.message}
              {...form.register("mci_number")}
            />
          </SimpleGrid>
          <Group justify="flex-end">
            <Button type="submit" tone="primary" size="xs" loading={createMutation.isPending}>
              Save doctor profile &amp; continue
            </Button>
          </Group>
        </Stack>
      </form>
    </Card>
  );
}

/** Returns true when a signoff review failure is due to a missing active doctor profile. */
export function isMissingDoctorProfileError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : "";
  return /active doctor profile|registration number/i.test(msg);
}

/** Renders either inline doctor registration setup or a retryable signoff load error. */
export function SignPreviewError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  if (isMissingDoctorProfileError(error)) {
    return <InlineDoctorProfileCard onCreated={onRetry} />;
  }
  const message = error instanceof Error ? error.message : "Could not load signoff details.";
  return (
    <Alert tone="danger" icon={<IconAlertTriangle size={16} />} title="Cannot load signoff details">
      <Stack gap="xs">
        <Text size="sm">{message}</Text>
        <Button size="xs" tone="secondary" onClick={onRetry}>
          Retry
        </Button>
      </Stack>
    </Alert>
  );
}
