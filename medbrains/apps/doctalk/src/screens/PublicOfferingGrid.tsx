/**
 * Offering grid (Services, Courses, OTC Items) for the public doctor micro-website.
 */
import { Badge, Box, Button, Card, Group, SimpleGrid, Stack, Text } from "@mantine/core";
import { IconBrandWhatsapp, IconQrcode } from "@tabler/icons-react";
import { buildWhatsAppUrl } from "../data/clinicalHelpers";
import type { ClinicProfile, MicroOffering } from "../store/clinicTypes";

export interface PublicOfferingGridProps {
  profile: ClinicProfile;
  currencySymbol: string;
  items: MicroOffering[];
  actionLabel: string;
  onSelectItem: (item: MicroOffering) => void;
}

/** Renders published clinic services, courses, or OTC products with UPI and WhatsApp actions. */
export function PublicOfferingGrid({
  profile,
  currencySymbol,
  items,
  actionLabel,
  onSelectItem,
}: PublicOfferingGridProps) {
  if (items.length === 0) {
    return (
      <Text size="sm" c="dimmed" py="md">
        No listings published in this tab yet.
      </Text>
    );
  }
  return (
    <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm" mt="sm">
      {items.map((item) => {
        const waText = `Hello ${profile.name}, I would like to ${actionLabel.toLowerCase()}: "${item.title}" (${currencySymbol}${item.price}). Please share next steps.`;
        return (
          <Card key={item.id} withBorder padding="md" radius="sm">
            <Stack gap="xs" justify="space-between" h="100%">
              <Box>
                <Group justify="space-between" align="flex-start">
                  <Badge size="xs" variant="light">
                    {item.tag}
                  </Badge>
                  <Text fw={800} size="md" c="blue">
                    {currencySymbol}
                    {item.price}
                  </Text>
                </Group>
                <Text fw={700} size="sm" mt={6}>
                  {item.title}
                </Text>
                <Text size="xs" c="dimmed" mt={4}>
                  {item.description}
                </Text>
              </Box>
              <Group gap="xs" wrap="wrap" mt="xs">
                <Button
                  size="xs"
                  leftSection={<IconQrcode size={14} />}
                  onClick={() => onSelectItem(item)}
                >
                  {actionLabel} (UPI / Direct)
                </Button>
                <Button
                  component="a"
                  href={buildWhatsAppUrl(profile.phone ?? "", waText)}
                  target="_blank"
                  rel="noopener noreferrer"
                  size="xs"
                  color="green"
                  variant="light"
                  leftSection={<IconBrandWhatsapp size={14} />}
                >
                  WhatsApp
                </Button>
              </Group>
            </Stack>
          </Card>
        );
      })}
    </SimpleGrid>
  );
}
