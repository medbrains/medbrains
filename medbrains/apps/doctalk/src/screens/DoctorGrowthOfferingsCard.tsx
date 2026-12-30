/**
 * Micro-website storefront offerings card (Services, Courses, OTC Items) for DoctorGrowthScreen.
 */
import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Card,
  Group,
  NumberInput,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import {
  IconBook,
  IconExternalLink,
  IconPlus,
  IconShoppingBag,
  IconStethoscope,
  IconTrash,
} from "@tabler/icons-react";
import type { MicroOffering } from "../store/clinicTypes";

export interface DoctorGrowthOfferingsCardProps {
  clinicCode: string;
  currencySymbol: string;
  offerings: MicroOffering[];
  itemKind: "service" | "course" | "product";
  setItemKind: (v: "service" | "course" | "product") => void;
  setItemTag: (v: string) => void;
  itemTitle: string;
  setItemTitle: (v: string) => void;
  itemDesc: string;
  setItemDesc: (v: string) => void;
  itemPrice: number | string;
  setItemPrice: (v: number | string) => void;
  onAddOffering: (e: React.FormEvent) => void;
  onRemoveOffering: (id: string) => void;
  onPreviewPublicPage: () => void;
}

/** Manages services, courses, and OTC items shown on the public clinic micro-website. */
export function DoctorGrowthOfferingsCard({
  clinicCode,
  currencySymbol,
  offerings,
  itemKind,
  setItemKind,
  setItemTag,
  itemTitle,
  setItemTitle,
  itemDesc,
  setItemDesc,
  itemPrice,
  setItemPrice,
  onAddOffering,
  onRemoveOffering,
  onPreviewPublicPage,
}: DoctorGrowthOfferingsCardProps) {
  return (
    <Card withBorder padding="lg" radius="md">
      <Stack gap="md">
        <Group justify="space-between" wrap="wrap">
          <Box>
            <Group gap="xs">
              <IconShoppingBag size={18} />
              <Text fw={700}>Micro-Website Storefront: Services, Courses &amp; OTC Items</Text>
            </Group>
            <Text size="xs" c="dimmed">
              Everything you add here appears live on your public{" "}
              <strong>docta.lk/dr/{clinicCode.toLowerCase()}</strong> micro-website with instant UPI
              QR payment &amp; WhatsApp order/booking (0% commission).
            </Text>
          </Box>
          <Button
            size="xs"
            variant="light"
            leftSection={<IconExternalLink size={14} />}
            onClick={onPreviewPublicPage}
          >
            View Live Micro-Website
          </Button>
        </Group>

        <form onSubmit={onAddOffering}>
          <SimpleGrid cols={{ base: 1, sm: 5 }} spacing="xs" style={{ alignItems: "end" }}>
            <SegmentedControl
              size="xs"
              value={itemKind}
              onChange={(v) => {
                const next = v as "service" | "course" | "product";
                setItemKind(next);
                setItemTag(
                  next === "course"
                    ? "Online Course"
                    : next === "product"
                      ? "OTC Kit"
                      : "In-Clinic / Video",
                );
              }}
              data={[
                { value: "service", label: "Service" },
                { value: "course", label: "Course" },
                { value: "product", label: "Item" },
              ]}
            />
            <TextInput
              size="xs"
              label="Title"
              placeholder="e.g. Scaling / Diabetes Course / Care Kit"
              value={itemTitle}
              onChange={(e) => setItemTitle(e.currentTarget.value)}
              required
            />
            <TextInput
              size="xs"
              label="Short Description"
              placeholder="What the patient receives"
              value={itemDesc}
              onChange={(e) => setItemDesc(e.currentTarget.value)}
            />
            <NumberInput
              size="xs"
              label={`Price (${currencySymbol.trim()})`}
              min={0}
              value={itemPrice}
              onChange={setItemPrice}
            />
            <Button type="submit" size="xs" leftSection={<IconPlus size={14} />}>
              Publish to Micro-Site
            </Button>
          </SimpleGrid>
        </form>

        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="sm">
          {offerings.map((o) => (
            <Card key={o.id} withBorder padding="sm" radius="sm">
              <Group justify="space-between" align="flex-start" wrap="nowrap">
                <Stack gap={4}>
                  <Group gap={6}>
                    <Badge
                      size="xs"
                      color={o.kind === "course" ? "grape" : o.kind === "product" ? "teal" : "blue"}
                      variant="light"
                      leftSection={
                        o.kind === "course" ? (
                          <IconBook size={10} />
                        ) : o.kind === "product" ? (
                          <IconShoppingBag size={10} />
                        ) : (
                          <IconStethoscope size={10} />
                        )
                      }
                    >
                      {o.kind.toUpperCase()}
                    </Badge>
                    <Badge size="xs" variant="default">
                      {o.tag}
                    </Badge>
                  </Group>
                  <Text size="sm" fw={700}>
                    {o.title}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {o.description}
                  </Text>
                  <Text size="sm" fw={800} c="blue">
                    {currencySymbol}
                    {o.price}
                  </Text>
                </Stack>
                <ActionIcon
                  size="sm"
                  variant="subtle"
                  color="red"
                  aria-label={`Remove ${o.title}`}
                  onClick={() => onRemoveOffering(o.id)}
                >
                  <IconTrash size={14} />
                </ActionIcon>
              </Group>
            </Card>
          ))}
        </SimpleGrid>
      </Stack>
    </Card>
  );
}
