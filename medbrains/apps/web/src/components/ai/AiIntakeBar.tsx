import { Group, Stack, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { aiApi } from "@medbrains/api/modules/ai";
import { IconCheck, IconSparkles, IconX } from "@tabler/icons-react";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { AiLabel, AiOrb, AiThinkingLoader, Button, Card, Input } from "@/components/ui";
import { useAiEnabled } from "@/hooks/useAiEnabled";

export interface AiIntakeBarProps {
  /** Which clinical intake form to extract fields for. */
  kind: "registration" | "vitals";
  /** Example prompt shown inside the input (e.g. Hindi / Hinglish / Tamil sample). */
  placeholder: string;
  /** Called with the extracted draft object so the form can populate fields for review. */
  onDraft: (draft: Record<string, unknown>) => void;
}

/**
 * Non-intrusive multilingual AI draft bar for Patient Registration and Vitals.
 * Staff can type in Hindi, Hinglish, Tamil, or English to pre-fill form fields
 * as a draft for review. Renders nothing when hospital AI is switched off.
 */
export function AiIntakeBar({ kind, placeholder, onDraft }: AiIntakeBarProps) {
  const { enabled } = useAiEnabled();
  const [expanded, setExpanded] = useState(false);
  const [text, setText] = useState("");

  const extract = useMutation({
    mutationFn: (input: string) => aiApi.draftIntake({ kind, text: input }),
    onSuccess: (res) => {
      onDraft(res.draft);
      setText("");
      setExpanded(false);
      notifications.show({
        title: "Draft filled",
        message: "Review each field before saving.",
        color: "success",
        icon: <IconCheck size={16} />,
      });
    },
    onError: (err: Error) => {
      notifications.show({
        title: "Could not fill draft",
        message: err.message,
        color: "danger",
      });
    },
  });

  if (!enabled) return null;

  if (!expanded) {
    return (
      <Group justify="flex-end">
        <Button
          size="xs"
          tone="ghost"
          leftSection={<AiOrb variant="halo" size={16} />}
          onClick={() => setExpanded(true)}
        >
          Fill from Hindi / Indic text
        </Button>
      </Group>
    );
  }

  /** Sends non-empty free text to the AI intake draft endpoint. */
  const submit = () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    extract.mutate(trimmed);
  };

  return (
    <Card withBorder padding="sm">
      <Stack gap="xs">
        <Group justify="space-between" wrap="nowrap">
          <Group gap="xs">
            <AiOrb variant="halo" size={16} state={extract.isPending ? "thinking" : "idle"} />
            <AiLabel />
            <Text size="xs" fw={600}>
              Hindi / Indic quick fill (draft only — review before saving)
            </Text>
          </Group>
          <Button
            size="xs"
            tone="ghost"
            leftSection={<IconX size={16} />}
            onClick={() => setExpanded(false)}
          >
            Hide
          </Button>
        </Group>
        <Group gap="xs" align="flex-end" wrap="nowrap">
          <Input
            style={{ flex: 1 }}
            aria-label="Describe details in Hindi, Tamil, Hinglish, or English"
            placeholder={placeholder}
            value={text}
            onChange={(e) => setText(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                submit();
              }
            }}
          />
          <Button
            size="sm"
            tone="primary"
            leftSection={<IconSparkles size={16} />}
            loading={extract.isPending}
            disabled={!text.trim()}
            onClick={submit}
          >
            Fill draft
          </Button>
        </Group>
        {extract.isPending && (
          <AiThinkingLoader variant="halo" size={18} label="Reading text & drafting fields…" />
        )}
      </Stack>
    </Card>
  );
}
