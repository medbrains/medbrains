import { zodResolver } from "@hookform/resolvers/zod";
import { Divider, Group, Stack, Text } from "@mantine/core";
import { IconMail, IconPlus, IconTrash } from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Alert, Badge, Button, IconButton, Input, toast } from "@/components/ui";
import { settingsSetupService } from "@/services/settingsSetup.service";

const MAX_RECIPIENTS = 10;
const QUERY_KEY = ["backup-alert-emails"] as const;

const recipientSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address."),
});

type RecipientForm = z.infer<typeof recipientSchema>;

/** Renders the editable list of backup alert email recipients with remove controls. */
function RecipientChips(props: {
  emails: string[];
  busy: boolean;
  onRemove: (email: string) => void;
}) {
  const { emails, busy, onRemove } = props;
  if (emails.length === 0) {
    return (
      <Text size="xs" c="dimmed">
        No extra alert recipients yet. Add hospital owner or IT emails to receive automatic backup
        alerts.
      </Text>
    );
  }
  return (
    <Group gap="xs" wrap="wrap">
      {emails.map((email) => (
        <Group key={email} gap={4} wrap="nowrap">
          <Badge tone="info">{email}</Badge>
          <IconButton
            size="xs"
            tone="danger"
            aria-label={`Remove ${email}`}
            disabled={busy}
            onClick={() => onRemove(email)}
          >
            <IconTrash size={16} aria-hidden />
          </IconButton>
        </Group>
      ))}
    </Group>
  );
}

/** Manages up to 10 email recipients notified when standalone desktop cloud backups land. */
export function BackupAlertEmailsSection() {
  const queryClient = useQueryClient();
  const { data, isError, isPending } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => settingsSetupService.getBackupAlertEmails(),
    staleTime: 60_000,
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<RecipientForm>({
    resolver: zodResolver(recipientSchema),
    defaultValues: { email: "" },
  });

  const saveMutation = useMutation({
    mutationFn: (next: string[]) => settingsSetupService.updateBackupAlertEmails(next),
    onSuccess: (updated) => {
      queryClient.setQueryData(QUERY_KEY, updated);
      toast.success("Backup alert recipients updated.", {
        id: "backup-alert-emails-saved",
        title: "Saved",
      });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not save alert emails.", {
        id: "backup-alert-emails-error",
        title: "Save failed",
      });
    },
  });

  if (isError) {
    return (
      <Stack gap="xs">
        <Divider />
        <Alert tone="warning" title="Could not load alert recipients">
          Refresh the page to retry loading backup alert emails.
        </Alert>
      </Stack>
    );
  }

  if (isPending || !data || !Array.isArray(data.emails)) return null;
  const emails = data.emails;

  /** Validates duplicates/cap and saves a newly added recipient email. */
  const onAdd = handleSubmit(({ email }) => {
    if (emails.includes(email)) {
      setError("email", { message: "This email is already on the alert list." });
      return;
    }
    if (emails.length >= MAX_RECIPIENTS) {
      setError("email", { message: `At most ${MAX_RECIPIENTS} alert emails are allowed.` });
      return;
    }
    saveMutation.mutate([...emails, email], { onSuccess: () => reset() });
  });

  return (
    <Stack gap="xs">
      <Divider />
      <Group justify="space-between" wrap="wrap" gap="xs">
        <Group gap="xs">
          <IconMail size={16} aria-hidden />
          <Text size="sm" fw={600}>
            Backup safety alert emails
          </Text>
          <Badge tone="neutral">
            {emails.length} / {MAX_RECIPIENTS}
          </Badge>
        </Group>
      </Group>
      <RecipientChips
        emails={emails}
        busy={saveMutation.isPending}
        onRemove={(target) => saveMutation.mutate(emails.filter((e) => e !== target))}
      />
      <form onSubmit={(e) => void onAdd(e)} noValidate>
        <Group align="flex-start" gap="xs" wrap="wrap">
          <Input
            aria-label="Backup alert email"
            placeholder="owner@hospital.in"
            error={errors.email?.message}
            disabled={saveMutation.isPending || emails.length >= MAX_RECIPIENTS}
            {...register("email")}
          />
          <Button
            type="submit"
            tone="secondary"
            size="sm"
            leftSection={<IconPlus size={16} aria-hidden />}
            loading={saveMutation.isPending}
            disabled={emails.length >= MAX_RECIPIENTS}
          >
            Add email
          </Button>
        </Group>
      </form>
    </Stack>
  );
}
