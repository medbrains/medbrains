/**
 * Pricing plans grid for the DocTalk (docta.lk) landing page.
 */
import {
  Badge,
  Button,
  Card,
  Container,
  Group,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { IconCheck } from "@tabler/icons-react";
import { COUNTRY_PACKS, type CountryCode } from "../data/packs";

const PLANS = [
  {
    name: "Solo starter",
    priceKey: "free",
    period: "/mo · 30-day trial",
    points: [
      "EasyBook website widget",
      "Your own Google Meet rooms",
      "OPD queue, e-Rx & allergy checks",
    ],
    featured: false,
  },
  {
    name: "Clinic pro",
    priceKey: "pro",
    period: "/doctor/mo",
    points: [
      "Isolated cloud clinic workspace",
      "AI case sheet & lab drafts",
      "Pharmacy, labs & waiting-room TV",
    ],
    featured: true,
  },
  {
    name: "MedBrains hospital",
    priceKey: "custom",
    period: "multi-specialty",
    points: [
      "Full IPD, ICU, OT & inventory",
      "ABDM, regional tax & audit logs",
      "Dedicated VPC or on-premise",
    ],
    featured: false,
  },
];

export interface LandingPricingSectionProps {
  country: CountryCode;
}

/** Renders the three simple DocTalk pricing tiers localized to the active country pack. */
export function LandingPricingSection({ country }: LandingPricingSectionProps) {
  const pack = COUNTRY_PACKS[country];
  return (
    <Container id="pricing" size="lg" py={{ base: 56, md: 80 }}>
      <Stack gap={6} mb="xl">
        <Text size="xs" ff="monospace" fw={600} c="blue">
          PRICING
        </Text>
        <Title order={2} fz={{ base: 26, md: 32 }}>
          Simple plans for small practices
        </Title>
        <Text size="sm" c="dimmed">
          Zero pharma ads · Zero paid rankings · Your clinic data stays yours.
        </Text>
      </Stack>
      <SimpleGrid cols={{ base: 1, md: 3 }} spacing="lg">
        {PLANS.map((plan) => (
          <Card
            key={plan.name}
            withBorder
            padding="lg"
            radius="md"
            style={plan.featured ? { borderColor: "var(--mantine-color-blue-6)" } : undefined}
          >
            <Stack gap="md" justify="space-between" h="100%">
              <Stack gap="xs">
                <Group justify="space-between" wrap="nowrap">
                  <Text fw={600}>{plan.name}</Text>
                  {plan.featured && (
                    <Badge size="xs" variant="light">
                      Popular
                    </Badge>
                  )}
                </Group>
                <Group align="baseline" gap={6}>
                  <Title order={3} fz={28}>
                    {plan.priceKey === "free"
                      ? `${pack.symbol}0`
                      : plan.priceKey === "pro"
                        ? `${pack.symbol}${Number(pack.defaultFee) * 3}`
                        : "Custom"}
                  </Title>
                  <Text size="xs" c="dimmed">
                    {plan.period}
                  </Text>
                </Group>
                <Stack gap={8} mt="xs">
                  {plan.points.map((pt) => (
                    <Group key={pt} gap="xs" wrap="nowrap" align="flex-start">
                      <IconCheck size={14} style={{ marginTop: 3, flexShrink: 0 }} />
                      <Text size="sm" c="dimmed">
                        {pt}
                      </Text>
                    </Group>
                  ))}
                </Stack>
              </Stack>
              {plan.priceKey === "custom" ? (
                <Button
                  component="a"
                  href="https://www.medbrains.in?utm_source=doctalk&utm_medium=app&utm_campaign=landing_pricing"
                  target="_blank"
                  rel="noopener noreferrer"
                  variant="default"
                  fullWidth
                >
                  Visit medbrains.in
                </Button>
              ) : (
                <Button
                  component="a"
                  href="#signup"
                  variant={plan.featured ? "filled" : "default"}
                  fullWidth
                >
                  Start free
                </Button>
              )}
            </Stack>
          </Card>
        ))}
      </SimpleGrid>
    </Container>
  );
}
