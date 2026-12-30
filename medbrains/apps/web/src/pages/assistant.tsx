import { Box, Flex, Group, ScrollArea, Stack, Text, UnstyledButton } from "@mantine/core";
import { aiApi } from "@medbrains/api/modules/ai";
import { useAuthStore } from "@medbrains/stores";
import { P } from "@medbrains/types";
import {
  IconDownload,
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconLayoutSidebarRightCollapse,
  IconLayoutSidebarRightExpand,
  IconMessagePlus,
  IconMinus,
  IconX,
} from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import {
  AiChatPanel,
  type ChatSource,
  messageParts,
  SseTransport,
  useAiChat,
} from "@/components/ai";
import { fromStored } from "@/components/ai/transport/stored";
import { widgetText } from "@/components/ai/widgets/format";
import { Alert, Button, IconButton } from "@/components/ui";
import { useAiEnabled } from "@/hooks/useAiEnabled";
import { useRequirePermission } from "@/hooks/useRequirePermission";
import classes from "./assistant.module.scss";

// ai-label-exempt: renders AiChatPanel, which carries the label; titles are the user's own question.

/** "Good afternoon, Asha": the workspace greets its owner by first name. */
function greetingFor(fullName: string | undefined, now: Date): string {
  const hour = now.getHours();
  const part = hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
  const first = fullName?.trim().split(/\s+/)[0];
  return first ? `Good ${part}, ${first}` : `Good ${part}`;
}

/** Download the current thread as a markdown transcript (programmatic, no UI markup). */
function downloadTranscript(lines: string): void {
  const blob = new Blob([lines], { type: "text/markdown" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "medbrains-assistant.md";
  anchor.click();
  URL.revokeObjectURL(url);
}

export function AssistantPage() {
  useRequirePermission(P.AI.ASSISTANT_USE);
  const { enabled: aiEnabled, isLoading: aiLoading } = useAiEnabled();
  const navigate = useNavigate();

  if (!aiLoading && !aiEnabled) {
    return (
      <Stack p="lg" maw={560} gap="md">
        <Alert tone="info" title="AI Assistant is switched off">
          Your hospital administrator has disabled AI features. Turn AI on in Infrastructure
          Settings to use the assistant.
        </Alert>
        <Group>
          <Button tone="secondary" size="sm" onClick={() => navigate("/home")}>
            Back to Home
          </Button>
        </Group>
      </Stack>
    );
  }
  return <AssistantWorkspace aiEnabled={aiEnabled} />;
}

/** Renders the full-page assistant workspace once AI is enabled for the tenant. */
function AssistantWorkspace({ aiEnabled }: { aiEnabled: boolean }) {
  const navigate = useNavigate();
  const transport = useMemo(() => new SseTransport(), []);
  const controller = useAiChat({ transport });
  const [historyOpen, setHistoryOpen] = useState(true);
  const [detailOpen, setDetailOpen] = useState(true);
  const fullName = useAuthStore((s) => s.user?.full_name);
  const greeting = useMemo(() => greetingFor(fullName, new Date()), [fullName]);

  const { data: conversations = [] } = useQuery({
    queryKey: ["ai-conversations"],
    queryFn: () => aiApi.listAiConversations(),
    enabled: aiEnabled,
  });

  const openConversation = async (id: string) => {
    const loaded = await aiApi.getAiConversationMessages(id);
    controller.hydrate(loaded.map(fromStored));
    transport.setConversationId(id);
  };

  const newChat = () => {
    controller.reset();
    transport.setConversationId(undefined);
  };

  // Sources cited across the thread — the right-hand detail panel.
  const sources: ChatSource[] = controller.messages.flatMap((m) =>
    messageParts(m).flatMap((p) => (p.type === "sources" ? p.sources : [])),
  );

  const onDownload = () => {
    // A chart or table in an answer goes into the transcript as text.
    const md = controller.messages
      .map((m) => {
        const said = `**${m.role === "user" ? "You" : "Assistant (AI-generated)"}:** ${m.content}`;
        const shown = (m.widgets ?? []).map(widgetText);
        return [said, ...shown].join("\n\n");
      })
      .join("\n\n");
    downloadTranscript(md);
  };

  return (
    <Box className={classes.wrap}>
      <Group className={classes.pageHead} justify="space-between" wrap="nowrap">
        <Text component="h1" fw={700} size="md">
          Assistant
        </Text>
        <Group gap={4} wrap="nowrap">
          <IconButton
            tone="default"
            size="sm"
            aria-label="Minimize assistant"
            onClick={() => navigate(-1)}
          >
            <IconMinus size={16} />
          </IconButton>
          <IconButton
            tone="default"
            size="sm"
            aria-label="Close assistant"
            onClick={() => navigate("/dashboard")}
          >
            <IconX size={16} />
          </IconButton>
        </Group>
      </Group>
      <Flex className={classes.page}>
        {historyOpen ? (
          <Box className={classes.side} component="aside" aria-label="Conversation history">
            <Group className={classes.sideHead} justify="space-between" wrap="nowrap">
              <Text component="h2" fw={600} size="sm">
                History
              </Text>
              <IconButton
                tone="default"
                size="sm"
                aria-label="Collapse history"
                aria-expanded
                onClick={() => setHistoryOpen(false)}
              >
                <IconLayoutSidebarLeftCollapse size={16} />
              </IconButton>
            </Group>
            <Box className={classes.sideBody}>
              <Button
                tone="secondary"
                size="xs"
                fullWidth
                leftSection={<IconMessagePlus size={14} />}
                onClick={newChat}
              >
                New chat
              </Button>
              <ScrollArea className={classes.list} type="hover">
                <Stack gap={2}>
                  {conversations.length === 0 ? (
                    <Text size="xs" c="dimmed" p="xs">
                      No conversations yet.
                    </Text>
                  ) : (
                    conversations.map((c) => (
                      <UnstyledButton
                        key={c.id}
                        className={classes.convItem}
                        onClick={() => void openConversation(c.id)}
                      >
                        <Text size="xs" lineClamp={2}>
                          {c.title ?? "Untitled"}
                        </Text>
                      </UnstyledButton>
                    ))
                  )}
                </Stack>
              </ScrollArea>
            </Box>
          </Box>
        ) : (
          <UnstyledButton
            className={classes.collapsed}
            aria-label="Show history"
            aria-expanded={false}
            onClick={() => setHistoryOpen(true)}
          >
            <IconLayoutSidebarLeftExpand size={18} />
          </UnstyledButton>
        )}

        <Box className={classes.center}>
          <AiChatPanel controller={controller} title="MedBrains Assistant" greeting={greeting} />
        </Box>

        {detailOpen ? (
          <Box className={classes.side} component="aside" aria-label="Assistant details">
            <Group className={classes.sideHead} justify="space-between" wrap="nowrap">
              <Text component="h2" fw={600} size="sm">
                Details
              </Text>
              <IconButton
                tone="default"
                size="sm"
                aria-label="Collapse details"
                aria-expanded
                onClick={() => setDetailOpen(false)}
              >
                <IconLayoutSidebarRightCollapse size={16} />
              </IconButton>
            </Group>
            <Box className={classes.sideBody}>
              <Button
                tone="secondary"
                size="xs"
                fullWidth
                leftSection={<IconDownload size={14} />}
                disabled={controller.messages.length === 0}
                onClick={onDownload}
              >
                Download transcript
              </Button>
              <ScrollArea className={classes.list} type="hover">
                <Stack gap="xs">
                  <Text size="xs" fw={600} c="dimmed">
                    Sources
                  </Text>
                  {sources.length === 0 ? (
                    <Text size="xs" c="dimmed">
                      Cited sources and generated files appear here.
                    </Text>
                  ) : (
                    sources.map((s) => (
                      <Box key={s.id} className={classes.sourceItem}>
                        <Text size="xs" fw={600}>
                          {s.title}
                        </Text>
                        {s.snippet && (
                          <Text size="xs" c="dimmed" lineClamp={3}>
                            {s.snippet}
                          </Text>
                        )}
                      </Box>
                    ))
                  )}
                </Stack>
              </ScrollArea>
            </Box>
          </Box>
        ) : (
          <UnstyledButton
            className={classes.collapsed}
            aria-label="Show details"
            aria-expanded={false}
            onClick={() => setDetailOpen(true)}
          >
            <IconLayoutSidebarRightExpand size={18} />
          </UnstyledButton>
        )}
      </Flex>
    </Box>
  );
}
