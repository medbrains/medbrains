import { Box, CopyButton, Group, Stack, Text } from "@mantine/core";
import type { DemoLogin } from "@medbrains/types";
import { IconCheck, IconCopy, IconFlask } from "@tabler/icons-react";
import { type ReactNode, useId } from "react";
import { useTranslation } from "react-i18next";
import { Button, IconButton } from "@/components/ui";

interface DemoLoginsProps {
  /** The demo server's logins, as the sign-in options answer gave them. */
  demo: DemoLogin;
  /** Puts the chosen username and the shared password into the form. */
  onUse: (credentials: { username: string; password: string }) => void;
}

/**
 * The public demo's logins, printed above the form so a visitor can try a
 * role. Only the demo server sends them; a hospital install never does.
 */
export function DemoLogins({ demo, onUse }: DemoLoginsProps) {
  const { t } = useTranslation();
  const titleId = useId();
  return (
    <Box
      component="section"
      aria-labelledby={titleId}
      p="md"
      bg="var(--mb-accent-tint)"
      bd="1px solid var(--mb-accent-emphasis)"
      bdrs={0}
      data-testid="login-demo"
    >
      <Stack gap="sm">
        <Group gap="xs" wrap="nowrap">
          <IconFlask size={20} aria-hidden color="var(--mb-accent-fg)" />
          <Text id={titleId} component="h2" fw={700} size="md" c="var(--mb-accent-fg)">
            {t("demoLogin.title", "Demo credentials")}
          </Text>
        </Group>
        <Text size="sm" c="var(--mb-text-secondary)">
          {t("demoLogin.notice", "Demo hospital · made-up patients · resets every night")}
        </Text>
        <CredentialRow
          label={t("demoLogin.password", "Password, every role")}
          value={demo.password}
        />
        {demo.users.map((user) => (
          <CredentialRow key={user.username} label={user.label} value={user.username}>
            <Button
              tone="accent"
              size="xs"
              onClick={() => onUse({ username: user.username, password: demo.password })}
              aria-label={t("demoLogin.useRole", {
                defaultValue: "Use the {{role}} demo login",
                role: user.label,
              })}
            >
              {t("demoLogin.use", "Use")}
            </Button>
          </CredentialRow>
        ))}
      </Stack>
    </Box>
  );
}

interface CredentialRowProps {
  label: string;
  /** Printed large in monospace, with a copy button. */
  value: string;
  children?: ReactNode;
}

/** One labelled value the visitor can read, copy, or (with `children`) use. */
function CredentialRow({ label, value, children }: CredentialRowProps) {
  const { t } = useTranslation();
  return (
    <Group justify="space-between" wrap="nowrap" gap="xs">
      <Box miw={0}>
        <Text size="xs" c="var(--mb-text-secondary)">
          {label}
        </Text>
        <Text size="lg" fw={600} ff="monospace" style={{ overflowWrap: "anywhere" }}>
          {value}
        </Text>
      </Box>
      <Group gap="xs" wrap="nowrap">
        <CopyButton value={value}>
          {({ copied, copy }) => (
            <IconButton
              tone="accent"
              size="lg"
              onClick={copy}
              aria-label={t("demoLogin.copy", { defaultValue: "Copy {{label}}", label })}
            >
              {copied ? <IconCheck size={20} /> : <IconCopy size={20} />}
            </IconButton>
          )}
        </CopyButton>
        {children}
      </Group>
    </Group>
  );
}
