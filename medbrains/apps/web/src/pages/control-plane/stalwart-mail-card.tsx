/** Opt-in hardened Stalwart mail server setup card for Control Plane Studio HIS Setup (CP-2c.2). */
import { zodResolver } from "@hookform/resolvers/zod";
import { Code, Group, Stack, Text, Title } from "@mantine/core";
import { useHasPermission } from "@medbrains/stores";
import { type MailDnsRecord, P } from "@medbrains/types";
import {
  IconCheck,
  IconCopy,
  IconExternalLink,
  IconMail,
  IconRefresh,
  IconShieldLock,
} from "@tabler/icons-react";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useNavigate } from "react-router";
import { z } from "zod";
import { Alert, Badge, Button, Card, Input, Switch, Table } from "@/components/ui";
import {
  useProvisionStalwartDomainMutation,
  useStalwartDomainStatusQuery,
} from "./stalwart-mail.queries";

const LABEL_RE = /^[a-z0-9-]+$/;
const LAUNCH_CMD =
  'STALWART_ADMIN_SECRET="$(openssl rand -hex 32)" docker compose -f deploy/mail/docker-compose.yml up -d';

/** Linear-time RFC-1035 domain check (no regex backtracking; rejects IPs and single labels). */
function isValidMailDomain(raw: string): boolean {
  if (raw.length < 3 || raw.length > 253) return false;
  const labels = raw.split(".");
  if (labels.length < 2 || labels.every((l) => /^\d+$/.test(l))) return false;
  return labels.every(
    (l) =>
      l.length >= 1 && l.length <= 63 && !l.startsWith("-") && !l.endsWith("-") && LABEL_RE.test(l),
  );
}

const domainSchema = z.object({
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .refine(isValidMailDomain, "Use a valid domain like hospital.org"),
});

type DomainFormValues = z.infer<typeof domainSchema>;

/** Renders strict DNS records returned by the hardened Stalwart provisioner. */
function HardenedDnsTable({ records }: { records: MailDnsRecord[] }) {
  if (records.length === 0) return null;
  return (
    <Table striped highlightOnHover withTableBorder data-testid="stalwart-dns-table">
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Type</Table.Th>
          <Table.Th>Host</Table.Th>
          <Table.Th>Strict value</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {records.map((r) => (
          <Table.Tr key={`${r.record_type}:${r.host}:${r.value}`}>
            <Table.Td>
              <Badge tone="neutral">{r.record_type}</Badge>
            </Table.Td>
            <Table.Td>
              <Code>{r.host}</Code>
            </Table.Td>
            <Table.Td>
              <Code>{r.value}</Code>
            </Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

/** Renders the opted-in hardened Stalwart provisioning workflow and DNS bundle. */
function StalwartProvisionBody({
  canManage,
  onOpenFullMail,
}: {
  canManage: boolean;
  onOpenFullMail: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [copyErr, setCopyErr] = useState<string | null>(null);
  const statusQuery = useStalwartDomainStatusQuery(canManage);
  const provision = useProvisionStalwartDomainMutation();
  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<DomainFormValues>({
    resolver: zodResolver(domainSchema),
    defaultValues: { domain: "" },
  });

  /** Copies the hardened Docker Compose launch command to the clipboard safely. */
  const copyLaunchCmd = async () => {
    setCopyErr(null);
    try {
      await navigator.clipboard.writeText(LAUNCH_CMD);
      setCopied(true);
    } catch {
      setCopyErr("Clipboard unavailable — copy the compose command manually.");
    }
  };

  return (
    <Stack gap="sm">
      <Group gap="xs" wrap="wrap">
        <Badge tone="success">Pinned v0.15.5</Badge>
        <Badge tone="info">Loopback Admin API</Badge>
        <Badge tone="info">TLS 1.3 Submission</Badge>
        <Badge tone="accent">DMARC p=reject · SPF -all</Badge>
      </Group>
      <Alert tone="info" title="Zero-PHI email policy">
        Send authenticated portal alert links only — never email raw lab reports or prescriptions.
      </Alert>
      <Group justify="space-between" align="center" wrap="wrap" gap="xs">
        <Code>{LAUNCH_CMD}</Code>
        <Button
          tone="secondary"
          size="xs"
          leftSection={copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
          onClick={() => void copyLaunchCmd()}
        >
          {copied ? "Copied" : "Copy command"}
        </Button>
      </Group>
      {copyErr && <Alert tone="warning">{copyErr}</Alert>}
      <form onSubmit={handleSubmit((v) => provision.mutate(v.domain))}>
        <Group align="flex-end" wrap="wrap" gap="sm">
          <Controller
            name="domain"
            control={control}
            render={({ field }) => (
              <Input
                label="Hospital mail domain"
                placeholder="hospital.org"
                error={errors.domain?.message}
                disabled={!canManage}
                {...field}
              />
            )}
          />
          <Button
            tone="primary"
            type="submit"
            leftSection={<IconShieldLock size={16} />}
            loading={provision.isPending}
            disabled={!canManage}
          >
            Provision hardened domain
          </Button>
        </Group>
      </form>
      {!canManage && (
        <Text size="xs" c="dimmed">
          Requires admin settings permission (`admin.settings.general.manage`) to provision mail.
        </Text>
      )}
      {provision.isError && <Alert tone="danger">{provision.error.message}</Alert>}
      {statusQuery.data && (
        <Group justify="space-between" align="center" wrap="wrap" gap="xs">
          <Group gap="xs">
            <Badge tone={statusQuery.data.all_ok ? "success" : "warning"}>
              {statusQuery.data.all_ok ? "DNS verified" : "DNS propagation pending"}
            </Badge>
            <Text size="xs" c="dimmed">
              Tenant domain: {statusQuery.data.domain}
            </Text>
          </Group>
          <Button
            tone="secondary"
            size="xs"
            leftSection={<IconRefresh size={16} />}
            loading={statusQuery.isFetching}
            onClick={() => void statusQuery.refetch()}
          >
            Refresh DNS
          </Button>
        </Group>
      )}
      {provision.data &&
        statusQuery.data &&
        provision.data.domain.toLowerCase() !== statusQuery.data.domain.toLowerCase() && (
          <Alert tone="warning">
            Provisioned {provision.data.domain}, while live DNS checks track tenant domain{" "}
            {statusQuery.data.domain}. Update your custom domain in Domains &amp; email to monitor{" "}
            {provision.data.domain}.
          </Alert>
        )}
      {provision.data && <HardenedDnsTable records={provision.data.dns_records} />}
      <Group justify="flex-end">
        <Button
          tone="secondary"
          size="xs"
          rightSection={<IconExternalLink size={16} />}
          onClick={onOpenFullMail}
        >
          Manage mailboxes & SMTP
        </Button>
      </Group>
    </Stack>
  );
}

/** Strictly opt-in hardened Stalwart mail card inside Control Plane Studio HIS Setup. */
export function StalwartMailSetupCard() {
  const navigate = useNavigate();
  const canManage = useHasPermission(P.ADMIN.SETTINGS.GENERAL.MANAGE);
  const [optedIn, setOptedIn] = useState(false);

  return (
    <Card padding="md" withBorder data-testid="control-plane-stalwart-card">
      <Stack gap="sm">
        <Group justify="space-between" align="center" wrap="wrap">
          <Group gap="xs">
            <IconMail size={20} />
            <Title order={4}>Hardened Stalwart mail (opt-in)</Title>
          </Group>
          <Badge tone={optedIn ? "success" : "neutral"}>
            {optedIn ? "Opted in" : "Optional — OFF"}
          </Badge>
        </Group>
        <Switch
          label="Enable MedBrains-managed Hardened Stalwart Mail"
          description="Turn on only if this hospital wants self-hosted mail. Leave off for Google Workspace, Microsoft 365, Zoho, or SendGrid."
          checked={optedIn}
          onChange={(e) => setOptedIn(e.currentTarget.checked)}
        />
        {optedIn ? (
          <StalwartProvisionBody
            canManage={canManage}
            onOpenFullMail={() => navigate("/setup/domains-email")}
          />
        ) : (
          <Group justify="space-between" align="center" wrap="wrap" gap="xs">
            <Text size="xs" c="dimmed">
              No mail container is deployed unless you opt in. Configure external SMTP or SendGrid
              anytime in Domains &amp; email.
            </Text>
            <Button
              tone="secondary"
              size="xs"
              rightSection={<IconExternalLink size={16} />}
              onClick={() => navigate("/setup/domains-email")}
            >
              External SMTP / SendGrid
            </Button>
          </Group>
        )}
      </Stack>
    </Card>
  );
}
