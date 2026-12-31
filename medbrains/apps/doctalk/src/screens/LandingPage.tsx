/**
 * DocTalk (docta.lk) landing page for solo doctors and small clinics.
 * Keeps layout calm and uncrowded with one clear hero visual and direct signup.
 */
import {
  ActionIcon,
  Anchor,
  Box,
  Button,
  Card,
  Code,
  Container,
  CopyButton,
  Divider,
  Group,
  Image,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  ThemeIcon,
  Title,
  useMantineColorScheme,
} from "@mantine/core";
import {
  IconArrowRight,
  IconCheck,
  IconCopy,
  IconMoon,
  IconNotes,
  IconReceipt,
  IconSun,
  IconVideo,
} from "@tabler/icons-react";
import { ClinicSignupForm } from "../components/ClinicSignupForm";
import { useClinicStore } from "../store/clinicStore";
import { LandingPricingSection } from "./LandingPricingSection";

export interface LandingPageProps {
  onEnterDashboard: () => void;
  onOpenSignIn: () => void;
  onOpenFindDirectory: () => void;
}

const HIGHLIGHTS = [
  {
    icon: IconVideo,
    title: "Website booking",
    detail: "Add one script tag to your site. Patients pick a slot and join on Google Meet.",
  },
  {
    icon: IconNotes,
    title: "AI-drafted notes",
    detail: "Dictate consults and review SOAP notes, ICD-10 hints, and e-Rx before signing.",
  },
  {
    icon: IconReceipt,
    title: "Queues & receipts",
    detail: "Send signed orders to pharmacy or labs, share QR receipts, and run token TV.",
  },
];

/** Renders the calm hero visual frame with gentle motion disabled on reduced-motion. */
function HeroVisual() {
  return (
    <Box className="hero-visual">
      <Image
        src="/hero-illustration.webp"
        alt="A solo clinic doctor consulting a patient over a calm video call"
        className="hero-visual-media"
      />
    </Box>
  );
}

/** Airy landing page for docta.lk leading straight into clinic signup. */
export function LandingPage({
  onEnterDashboard,
  onOpenSignIn,
  onOpenFindDirectory,
}: LandingPageProps) {
  const clinic = useClinicStore((s) => s.clinic);
  const { colorScheme, toggleColorScheme } = useMantineColorScheme();
  const embedSnippet = `<script src="https://docta.lk/easybook.js" data-server="https://api.docta.lk" data-hospital="${clinic.code}" defer></script>`;

  return (
    <Box>
      <Paper
        component="header"
        withBorder
        radius={0}
        py="sm"
        style={{
          position: "sticky",
          top: 0,
          zIndex: 40,
          borderTop: 0,
          borderLeft: 0,
          borderRight: 0,
        }}
      >
        <Container size="lg">
          <Group justify="space-between" wrap="nowrap" gap="md">
            <Group gap="xs" wrap="nowrap">
              <Image src="/icon.png" alt="DocTalk icon" w={28} h={28} radius="xs" />
              <Text fw={700} size="lg" style={{ whiteSpace: "nowrap" }}>
                DocTalk
              </Text>
            </Group>

            <Group gap="md" wrap="nowrap">
              <Anchor
                component="button"
                type="button"
                size="sm"
                c="dimmed"
                fw={500}
                visibleFrom="sm"
                onClick={onOpenFindDirectory}
              >
                Find doctors
              </Anchor>
              <Anchor href="#pricing" size="sm" c="dimmed" fw={500} visibleFrom="sm">
                Pricing
              </Anchor>
              <ActionIcon
                variant="default"
                size="md"
                aria-label="Toggle light or dark theme"
                onClick={toggleColorScheme}
              >
                {colorScheme === "dark" ? <IconSun size={16} /> : <IconMoon size={16} />}
              </ActionIcon>
              <Button size="xs" variant="default" visibleFrom="xs" onClick={onOpenSignIn}>
                Sign in
              </Button>
              <Button component="a" href="#signup" size="xs">
                Start free
              </Button>
            </Group>
          </Group>
        </Container>
      </Paper>

      <Container size="lg" py={{ base: 48, md: 88 }}>
        <SimpleGrid
          cols={{ base: 1, md: 2 }}
          spacing={{ base: 32, md: 56 }}
          style={{ alignItems: "center" }}
        >
          <Stack gap="lg">
            <Title order={1} fz={{ base: 34, md: 48 }} lh={1.08}>
              Video consults and notes for solo clinics.
            </Title>
            <Text size="lg" c="dimmed" maw={460} lh={1.55}>
              Set up in a minute. Patients book on your site, join Google Meet, and you review
              AI-drafted notes and prescriptions before signing.
            </Text>
            <Group gap="sm" wrap="wrap">
              <Button
                component="a"
                href="#signup"
                size="md"
                rightSection={<IconArrowRight size={16} />}
              >
                Start free
              </Button>
              <Button size="md" variant="default" onClick={onEnterDashboard}>
                Open dashboard
              </Button>
            </Group>
          </Stack>

          <HeroVisual />
        </SimpleGrid>
      </Container>

      <Divider />

      <Container id="features" size="lg" py={{ base: 48, md: 72 }}>
        <SimpleGrid cols={{ base: 1, md: 3 }} spacing={{ base: "lg", md: "xl" }}>
          {HIGHLIGHTS.map((item) => {
            const Icon = item.icon;
            return (
              <Stack key={item.title} gap="xs">
                <ThemeIcon variant="light" size="lg" radius="md">
                  <Icon size={20} />
                </ThemeIcon>
                <Text fw={600} size="md">
                  {item.title}
                </Text>
                <Text size="sm" c="dimmed" lh={1.55}>
                  {item.detail}
                </Text>
              </Stack>
            );
          })}
        </SimpleGrid>
      </Container>

      <Divider />

      <Box id="signup" py={{ base: 56, md: 80 }}>
        <Container size="lg">
          <SimpleGrid
            cols={{ base: 1, md: 2 }}
            spacing={{ base: 32, md: 56 }}
            style={{ alignItems: "start" }}
          >
            <Stack gap="md">
              <Text size="xs" ff="monospace" fw={600} c="blue">
                60-SECOND SETUP
              </Text>
              <Title order={2} fz={{ base: 26, md: 34 }} lh={1.15}>
                Open your clinic workspace
              </Title>
              <Text size="sm" c="dimmed" maw={420} lh={1.6}>
                Pick your country pack and medical system. Your records live in an isolated clinic
                workspace and move smoothly into full MedBrains when you grow.
              </Text>
              <Stack gap={8} mt="xs">
                <Group gap="xs" wrap="nowrap">
                  <IconCheck size={15} />
                  <Text size="sm">Instant access to your dashboard</Text>
                </Group>
                <Group gap="xs" wrap="nowrap">
                  <IconCheck size={15} />
                  <Text size="sm">No per-minute video markup</Text>
                </Group>
                <Group gap="xs" wrap="nowrap">
                  <IconCheck size={15} />
                  <Text size="sm">Doctor review required before signing</Text>
                </Group>
              </Stack>
            </Stack>

            <Card withBorder shadow="xs" padding="lg" radius="md">
              <ClinicSignupForm
                submitLabel="Create Clinic & Go to Dashboard"
                onComplete={onEnterDashboard}
              />
            </Card>
          </SimpleGrid>
        </Container>
      </Box>

      <Divider />

      <LandingPricingSection country={clinic.country} />

      <Divider />

      <Container id="embed" size="lg" py="xl">
        <Group justify="space-between" align="center" gap="md" wrap="wrap">
          <Stack gap={4} maw={640}>
            <Text size="sm" fw={600}>
              Embed booking on your website
            </Text>
            <Code>{embedSnippet}</Code>
          </Stack>
          <CopyButton value={embedSnippet}>
            {({ copied, copy }) => (
              <Button
                size="xs"
                variant={copied ? "light" : "default"}
                color={copied ? "green" : undefined}
                leftSection={copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                onClick={copy}
              >
                {copied ? "Copied" : "Copy snippet"}
              </Button>
            )}
          </CopyButton>
        </Group>
      </Container>

      <Divider />

      <Container size="lg" py="lg">
        <Group justify="space-between" wrap="wrap" gap="sm">
          <Text size="xs" c="dimmed">
            DocTalk (docta.lk) · Part of MedBrains
          </Text>
          <Group gap="md">
            <Anchor
              component="button"
              type="button"
              size="xs"
              c="dimmed"
              onClick={onOpenFindDirectory}
            >
              Find doctors
            </Anchor>
            <Anchor href="https://app.docta.lk" size="xs" c="dimmed">
              app.docta.lk
            </Anchor>
            <Anchor
              href="https://www.medbrains.in?utm_source=doctalk&utm_medium=app&utm_campaign=landing_footer"
              target="_blank"
              rel="noopener noreferrer"
              size="xs"
              c="dimmed"
            >
              medbrains.in
            </Anchor>
          </Group>
        </Group>
      </Container>
    </Box>
  );
}
