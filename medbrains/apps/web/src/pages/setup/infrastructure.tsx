import { zodResolver } from "@hookform/resolvers/zod";
import { Card, Group, SimpleGrid, Stack, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { adminApi } from "@medbrains/api/modules/admin";
import { type AiSettings, P, type UpdateAiSettingsRequest } from "@medbrains/types";
import { IconKey, IconServerCog } from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type Control, Controller, type UseFormRegister, useForm } from "react-hook-form";
import { z } from "zod";
import { PageHeader } from "@/components";
import { StartupChecksCard } from "@/components/admin/StartupChecksCard";
import { AiLabel, Alert, Badge, Button, Input, Select, Switch } from "@/components/ui";
import { AI_STATUS_QUERY_KEY } from "@/hooks/useAiEnabled";
import { useRequirePermission } from "@/hooks/useRequirePermission";

const SECRETS_LABEL: Record<string, string> = {
  env: "Environment variables",
  file: "File (sops / mounted)",
  "aws-secrets-manager": "AWS Secrets Manager",
};

/** The card's "follow the server" choice: a Select option cannot be empty. */
const SERVER_DEFAULT = "default";

const PROVIDER_OPTIONS = [
  { value: SERVER_DEFAULT, label: "Server default (AI_PROVIDER)" },
  { value: "off", label: "Off: no AI calls" },
  { value: "ollama", label: "On-prem model (Ollama, the hospital's own network)" },
  { value: "bedrock", label: "Amazon Bedrock in India (Mumbai / Hyderabad)" },
  { value: "anthropic", label: "Anthropic: outside India, synthetic or test data only" },
];

const SOURCE_LABEL: Record<AiSettings["provider_source"], string> = {
  hospital: "chosen on this screen",
  server: "set by this server (AI_PROVIDER)",
  default: "nobody chose a provider, so only the on-prem model is used",
};

const aiFormSchema = z.object({
  provider: z.enum([SERVER_DEFAULT, "off", "ollama", "bedrock", "anthropic"]),
  ollama_url: z.string(),
  model: z.string(),
  typed_actions: z.boolean(),
  assistant_enabled: z.boolean(),
});
type AiFormInput = z.infer<typeof aiFormSchema>;

const SWITCHES = [
  {
    name: "assistant_enabled",
    label: "AI for this hospital",
    description:
      "Off until an admin turns it on. Off stops the chat assistant and dictation drafts for this hospital; saving the model keeps it as it is.",
  },
  {
    name: "typed_actions",
    label: "Assistant uses typed actions for Registration and OPD",
    description:
      "Patient lookup, a patient's summary and today's OPD queue go through the same checks as the screen, and every use is audited. Turn off to fall back to the older read path.",
  },
] as const;

/** The hospital's `ai.config` on/off switches, inside the AI settings form. */
function AiSwitches({ control }: { control: Control<AiFormInput> }) {
  return SWITCHES.map(({ name, label, description }) => (
    <Controller
      key={name}
      control={control}
      name={name}
      render={({ field }) => (
        <Switch
          label={label}
          description={description}
          checked={field.value}
          onChange={(e) => field.onChange(e.currentTarget.checked)}
        />
      )}
    />
  ));
}

/** Where this hospital's AI calls go now, and who chose that. */
function EffectiveProvider({ ai }: { ai: AiSettings | undefined }) {
  if (!ai) return null;
  return (
    <Group gap="xs" mb="md">
      <Text size="sm">AI calls now go to</Text>
      <Badge tone={ai.effective_provider === "off" ? "neutral" : "primary"} size="sm">
        {PROVIDER_OPTIONS.find((o) => o.value === ai.effective_provider)?.label ??
          ai.effective_provider}
      </Badge>
      <Text size="sm" c="dimmed">
        {SOURCE_LABEL[ai.provider_source]}
      </Text>
    </Group>
  );
}

interface ProviderFieldsProps {
  control: Control<AiFormInput>;
  register: UseFormRegister<AiFormInput>;
  provider: AiFormInput["provider"];
}

/** The provider choice, with the address an on-prem model needs and Anthropic's warning. */
function ProviderFields({ control, register, provider }: ProviderFieldsProps) {
  return (
    <>
      <Controller
        control={control}
        name="provider"
        render={({ field }) => (
          <Select
            label="Provider"
            data={PROVIDER_OPTIONS}
            value={field.value}
            onChange={(v) => field.onChange(v ?? SERVER_DEFAULT)}
            allowDeselect={false}
          />
        )}
      />
      {provider === "anthropic" && (
        <Alert tone="warning" title="Outside India">
          Use Anthropic only with synthetic or test data, never with real patients.
        </Alert>
      )}
      {provider === "ollama" && (
        <Input
          label="Model machine address"
          placeholder="http://127.0.0.1:11434"
          description="An IP address or localhost on the hospital's own network."
          {...register("ollama_url")}
        />
      )}
    </>
  );
}

/** The form's values from the stored settings (or the defaults before they load). */
function toAiForm(ai: AiSettings | undefined): AiFormInput {
  const chosen = aiFormSchema.shape.provider.safeParse(ai?.provider);
  return {
    provider: chosen.success ? chosen.data : SERVER_DEFAULT,
    ollama_url: ai?.ollama_url ?? "",
    model: ai?.model ?? "",
    typed_actions: ai?.typed_actions ?? true,
    assistant_enabled: ai?.assistant_enabled ?? false,
  };
}

/** The save request: "server default" is sent as an empty provider. */
function fromAiForm(data: AiFormInput): UpdateAiSettingsRequest {
  const provider = data.provider === SERVER_DEFAULT ? "" : data.provider;
  return { ...data, provider, model: data.model.trim(), ollama_url: data.ollama_url.trim() };
}

export function InfrastructurePage() {
  useRequirePermission(P.ADMIN.SETTINGS.GENERAL.MANAGE);
  const queryClient = useQueryClient();

  const { data: status } = useQuery({
    queryKey: ["infra-status"],
    queryFn: () => adminApi.getInfraStatus(),
  });
  const { data: ai } = useQuery({
    queryKey: ["ai-settings"],
    queryFn: () => adminApi.getAiSettings(),
  });

  const { control, register, handleSubmit, watch } = useForm<AiFormInput>({
    resolver: zodResolver(aiFormSchema),
    values: toAiForm(ai),
  });

  const saveMutation = useMutation({
    mutationFn: (data: AiFormInput) => adminApi.updateAiSettings(fromAiForm(data)),
    onSuccess: () => {
      notifications.show({ title: "AI settings saved", message: "Updated.", color: "success" });
      void queryClient.invalidateQueries({ queryKey: ["ai-settings"] });
      void queryClient.invalidateQueries({ queryKey: AI_STATUS_QUERY_KEY });
    },
    onError: (err: Error) =>
      notifications.show({ title: "Save failed", message: err.message, color: "danger" }),
  });

  const onSave = handleSubmit((data) => saveMutation.mutate(data));

  return (
    <Stack>
      <PageHeader
        title="Infrastructure & Security"
        subtitle="Node-level secrets backend and per-tenant AI provider. IT-owned — these govern where keys live and which model powers AI features."
      />

      <Card withBorder padding="lg">
        <Group gap="xs" mb="sm">
          <IconServerCog size={18} />
          <Text fw={600}>Node status</Text>
          <Text size="xs" c="dimmed">
            (read-only — set at deploy time)
          </Text>
        </Group>
        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
          <Stack gap={2}>
            <Text size="xs" fw={600} c="dimmed">
              Secrets backend
            </Text>
            <Group gap="xs">
              <IconKey size={15} />
              <Badge tone="primary" size="sm">
                {status ? (SECRETS_LABEL[status.secrets_backend] ?? status.secrets_backend) : "…"}
              </Badge>
            </Group>
          </Stack>
          <Stack gap={2}>
            <Text size="xs" fw={600} c="dimmed">
              Deploy mode
            </Text>
            <Badge tone="neutral" size="sm">
              {status?.deploy_mode ?? "…"}
            </Badge>
          </Stack>
        </SimpleGrid>
      </Card>

      <StartupChecksCard checks={status?.startup_checks} />

      <Card withBorder padding="lg">
        <Group gap="xs" mb="xs">
          <Text fw={600}>AI provider</Text>
          <AiLabel
            size="sm"
            explainer={{
              title: "AI-assisted features",
              description:
                "The assistant, dictation drafts, AI code generation and AI course authoring use the provider below, for this hospital only.",
              model: ai?.model || "provider default",
            }}
          />
        </Group>
        <Text size="sm" c="dimmed" mb="xs">
          Patient data stays in India: use Off, an on-prem model or Bedrock in India for real
          patients. Anthropic has no API key (the server&apos;s AWS identity signs in); whether that
          is set up is under Startup checks above.
        </Text>
        <EffectiveProvider ai={ai} />

        <Stack gap="sm" maw={520}>
          <ProviderFields control={control} register={register} provider={watch("provider")} />
          <Input
            label="Model"
            placeholder="Provider default"
            description="Leave blank to use the provider's default model."
            {...register("model")}
          />
          <AiSwitches control={control} />
          <Group justify="flex-end">
            <Button tone="primary" onClick={() => void onSave()} loading={saveMutation.isPending}>
              Save AI settings
            </Button>
          </Group>
        </Stack>
      </Card>
    </Stack>
  );
}
