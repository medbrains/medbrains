/**
 * Vernacular health education, Google Business Profile copy kit, and peer referral cards
 * for DoctorGrowthScreen (Workspace 11).
 */
import {
  Button,
  Card,
  Code,
  CopyButton,
  Group,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { IconBrandWhatsapp, IconSend, IconSpeakerphone } from "@tabler/icons-react";
import { buildWhatsAppUrl } from "../data/clinicalHelpers";
import type { VernacularLang } from "../data/geoCompliance";

export interface DoctorGrowthKitCardsProps {
  areaLabel: string;
  eduLang: VernacularLang;
  setEduLang: (v: VernacularLang) => void;
  eduCard: { title: string; body: string };
  gbpKit: { description: string; servicesLine: string };
  peerName: string;
  setPeerName: (v: string) => void;
  peerPhone: string;
  setPeerPhone: (v: string) => void;
  peerInviteMsg: string;
}

/** Renders the NMC-safe vernacular health card, GBP copy kit, and peer referral invite. */
export function DoctorGrowthKitCards({
  areaLabel,
  eduLang,
  setEduLang,
  eduCard,
  gbpKit,
  peerName,
  setPeerName,
  peerPhone,
  setPeerPhone,
  peerInviteMsg,
}: DoctorGrowthKitCardsProps) {
  return (
    <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
      <Card withBorder padding="lg" radius="md">
        <Stack gap="sm">
          <Group justify="space-between" wrap="wrap" gap="xs">
            <Group gap="xs">
              <IconSpeakerphone size={18} />
              <Text fw={700}>Vernacular Health Education Card (NMC-Safe)</Text>
            </Group>
            <SegmentedControl
              size="xs"
              value={eduLang}
              onChange={(v) => setEduLang(v as VernacularLang)}
              data={[
                { value: "en", label: "English" },
                { value: "ta", label: "தமிழ்" },
                { value: "hi", label: "हिन्दी" },
                { value: "si", label: "සිංහල" },
              ]}
            />
          </Group>
          <Text size="sm" fw={600}>
            {eduCard.title}
          </Text>
          <Code block style={{ whiteSpace: "pre-wrap", fontSize: 12 }}>
            {eduCard.body}
          </Code>
          <Group gap="xs">
            <CopyButton value={eduCard.body}>
              {({ copied, copy }) => (
                <Button size="xs" variant="default" onClick={copy}>
                  {copied ? "Copied Post" : "Copy Educational Post"}
                </Button>
              )}
            </CopyButton>
            <Button
              component="a"
              href={buildWhatsAppUrl("", eduCard.body)}
              target="_blank"
              rel="noopener noreferrer"
              size="xs"
              color="green"
              variant="light"
              leftSection={<IconBrandWhatsapp size={14} />}
            >
              Post to WhatsApp Status
            </Button>
          </Group>
        </Stack>
      </Card>

      <Stack gap="md">
        <Card withBorder padding="md" radius="md">
          <Stack gap="xs">
            <Group justify="space-between">
              <Text fw={700} size="sm">
                Google Business Profile (Google Maps) Factual Copy Kit
              </Text>
              <CopyButton value={gbpKit.description}>
                {({ copied, copy }) => (
                  <Button size="compact-xs" variant="default" onClick={copy}>
                    {copied ? "Copied" : "Copy GBP Bio"}
                  </Button>
                )}
              </CopyButton>
            </Group>
            <Text size="xs" c="dimmed">
              {gbpKit.description}
            </Text>
            <Text size="xs" ff="monospace" c="blue">
              Services: {gbpKit.servicesLine}
            </Text>
          </Stack>
        </Card>

        <Card withBorder padding="md" radius="md">
          <Stack gap="xs">
            <Text fw={700} size="sm">
              Doctor-to-Doctor Local Referral Network (Grow Your Neighborhood)
            </Text>
            <Text size="xs" c="dimmed">
              Invite nearby specialists or diagnostic labs in {areaLabel} to exchange digital
              referrals on docta.lk.
            </Text>
            <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xs">
              <TextInput
                size="xs"
                placeholder="Colleague / Lab Name"
                value={peerName}
                onChange={(e) => setPeerName(e.currentTarget.value)}
              />
              <TextInput
                size="xs"
                placeholder="WhatsApp Number"
                value={peerPhone}
                onChange={(e) => setPeerPhone(e.currentTarget.value)}
              />
            </SimpleGrid>
            <Group justify="flex-end">
              <Button
                component="a"
                href={buildWhatsAppUrl(peerPhone, peerInviteMsg)}
                target="_blank"
                rel="noopener noreferrer"
                size="xs"
                color="green"
                leftSection={<IconSend size={14} />}
              >
                Send Referral Network Invite on WhatsApp
              </Button>
            </Group>
          </Stack>
        </Card>
      </Stack>
    </SimpleGrid>
  );
}
