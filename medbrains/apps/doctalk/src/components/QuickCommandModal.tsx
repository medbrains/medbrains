/**
 * Instant Cmd+K / Ctrl+K command palette to jump to any patient, workspace, or clinic action.
 */
import { Badge, Button, Group, Modal, Stack, Text, TextInput } from "@mantine/core";
import { IconArrowRight, IconSearch, IconStethoscope, IconUser } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { useClinicStore } from "../store/clinicStore";

export interface QuickActionItem {
  id: string;
  label: string;
  hint: string;
  onRun: () => void;
}

export interface QuickCommandModalProps {
  opened: boolean;
  onClose: () => void;
  actions: QuickActionItem[];
  onOpenPatientEmr: (visitId: string) => void;
}

/** Keyboard-first search palette for patients, modules, and one-click actions. */
export function QuickCommandModal({
  opened,
  onClose,
  actions,
  onOpenPatientEmr,
}: QuickCommandModalProps) {
  const visits = useClinicStore((s) => s.visits);
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();

  const matchedVisits = useMemo(() => {
    if (!needle) return visits.slice(0, 4);
    return visits
      .filter(
        (v) =>
          v.patient.toLowerCase().includes(needle) ||
          v.phone.includes(needle) ||
          v.token.toLowerCase().includes(needle) ||
          v.complaint.toLowerCase().includes(needle),
      )
      .slice(0, 5);
  }, [visits, needle]);

  const matchedActions = useMemo(() => {
    if (!needle) return actions.slice(0, 6);
    return actions.filter(
      (a) => a.label.toLowerCase().includes(needle) || a.hint.toLowerCase().includes(needle),
    );
  }, [actions, needle]);

  return (
    <Modal
      opened={opened}
      onClose={() => {
        setQuery("");
        onClose();
      }}
      size="lg"
      title={
        <Group gap="xs">
          <IconSearch size={16} />
          <Text fw={700}>Quick Jump (⌘K / Ctrl+K)</Text>
        </Group>
      }
    >
      <Stack gap="sm">
        <TextInput
          autoFocus
          placeholder="Search patient name, phone, token, or jump to EMR / Pharmacy / Billing / Settings..."
          leftSection={<IconSearch size={16} />}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
        />

        {matchedVisits.length > 0 && (
          <Stack gap={6}>
            <Text size="xs" ff="monospace" fw={700} c="dimmed">
              PATIENTS IN QUEUE
            </Text>
            {matchedVisits.map((v) => (
              <Button
                key={v.id}
                variant="subtle"
                justify="space-between"
                fullWidth
                leftSection={<IconUser size={15} />}
                rightSection={
                  <Group gap="xs">
                    {v.allergies.length > 0 && (
                      <Badge size="xs" color="red" variant="light">
                        {v.allergies.join(", ")}
                      </Badge>
                    )}
                    <Badge size="xs" variant="light">
                      Open EMR
                    </Badge>
                  </Group>
                }
                onClick={() => {
                  onOpenPatientEmr(v.id);
                  setQuery("");
                  onClose();
                }}
              >
                {v.token} · {v.patient} ({v.ageSex}) — {v.complaint}
              </Button>
            ))}
          </Stack>
        )}

        {matchedActions.length > 0 && (
          <Stack gap={6}>
            <Text size="xs" ff="monospace" fw={700} c="dimmed">
              WORKSPACES &amp; QUICK ACTIONS
            </Text>
            {matchedActions.map((act) => (
              <Button
                key={act.id}
                variant="subtle"
                justify="space-between"
                fullWidth
                leftSection={<IconStethoscope size={15} />}
                rightSection={<IconArrowRight size={14} />}
                onClick={() => {
                  act.onRun();
                  setQuery("");
                  onClose();
                }}
              >
                <Group gap="xs">
                  <Text size="sm" fw={600}>
                    {act.label}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {act.hint}
                  </Text>
                </Group>
              </Button>
            ))}
          </Stack>
        )}
      </Stack>
    </Modal>
  );
}
