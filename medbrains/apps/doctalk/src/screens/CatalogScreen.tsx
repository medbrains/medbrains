/**
 * Workspace 7: Clinic Pharmacy Formulary & Lab/Therapy Catalog Management.
 */
import {
  ActionIcon,
  Box,
  Button,
  Card,
  Group,
  NumberInput,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { IconTrash } from "@tabler/icons-react";
import { useState } from "react";
import { COUNTRY_PACKS } from "../data/packs";
import { useClinicStore } from "../store/clinicStore";

/** Workspace 7: Clinic Pharmacy Formulary & Lab/Therapy Catalog Management. */
export function CatalogScreen() {
  const clinic = useClinicStore((s) => s.clinic);
  const catalogMeds = useClinicStore((s) => s.catalogMeds);
  const catalogLabs = useClinicStore((s) => s.catalogLabs);
  const addCatalogMed = useClinicStore((s) => s.addCatalogMed);
  const removeCatalogMed = useClinicStore((s) => s.removeCatalogMed);
  const addCatalogLab = useClinicStore((s) => s.addCatalogLab);
  const removeCatalogLab = useClinicStore((s) => s.removeCatalogLab);

  const sym = COUNTRY_PACKS[clinic.country].symbol;
  const [medName, setMedName] = useState("");
  const [medSig, setMedSig] = useState("");
  const [medPrice, setMedPrice] = useState<number | string>(85);
  const [labName, setLabName] = useState("");
  const [labTat, setLabTat] = useState("6 hrs");
  const [labPrice, setLabPrice] = useState<number | string>(450);

  return (
    <Stack gap="md">
      <Box>
        <Text size="xs" ff="monospace" fw={700} c="blue" tt="uppercase">
          Clinic Masters
        </Text>
        <Title order={2}>Catalog Management (Medicines, AYUSH &amp; Labs)</Title>
      </Box>
      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
        <Card withBorder padding="md">
          <Title order={4} mb="sm">
            Pharmacy Formulary Catalog
          </Title>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!medName.trim()) return;
              addCatalogMed({
                name: medName.trim(),
                sig: medSig.trim() || "As directed",
                price: Number(medPrice) || 0,
              });
              setMedName("");
              setMedSig("");
            }}
          >
            <Group gap="xs" mb="sm" align="flex-end">
              <TextInput
                flex={1}
                label="Medicine (WHO INN / AYUSH)"
                placeholder="Tab. Azithromycin"
                value={medName}
                onChange={(e) => setMedName(e.currentTarget.value)}
                required
              />
              <TextInput
                w={130}
                label="Default Sig"
                placeholder="500mg OD 3d"
                value={medSig}
                onChange={(e) => setMedSig(e.currentTarget.value)}
              />
              <NumberInput
                w={90}
                label={`Price (${sym.trim()})`}
                value={medPrice}
                onChange={setMedPrice}
                min={0}
              />
              <Button type="submit">+ Add</Button>
            </Group>
          </form>
          <Table striped verticalSpacing="xs">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Medicine</Table.Th>
                <Table.Th>Default Sig</Table.Th>
                <Table.Th>Price</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {catalogMeds.map((m) => (
                <Table.Tr key={m.name}>
                  <Table.Td>
                    <Text fw={600} size="sm">
                      {m.name}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Text size="xs" c="dimmed">
                      {m.sig}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Text ff="monospace" size="sm">
                      {sym}
                      {m.price}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <ActionIcon
                      color="red"
                      variant="subtle"
                      aria-label={`Delete ${m.name}`}
                      onClick={() => removeCatalogMed(m.name)}
                    >
                      <IconTrash size={14} />
                    </ActionIcon>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Card>

        <Card withBorder padding="md">
          <Title order={4} mb="sm">
            Lab &amp; Therapy Service Catalog
          </Title>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!labName.trim()) return;
              addCatalogLab({
                name: labName.trim(),
                tat: labTat.trim() || "Same day",
                price: Number(labPrice) || 0,
              });
              setLabName("");
            }}
          >
            <Group gap="xs" mb="sm" align="flex-end">
              <TextInput
                flex={1}
                label="Test / Therapy"
                placeholder="Thyroid Profile"
                value={labName}
                onChange={(e) => setLabName(e.currentTarget.value)}
                required
              />
              <TextInput
                w={110}
                label="TAT"
                value={labTat}
                onChange={(e) => setLabTat(e.currentTarget.value)}
              />
              <NumberInput
                w={90}
                label={`Price (${sym.trim()})`}
                value={labPrice}
                onChange={setLabPrice}
                min={0}
              />
              <Button type="submit">+ Add</Button>
            </Group>
          </form>
          <Table striped verticalSpacing="xs">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Service / Test</Table.Th>
                <Table.Th>TAT</Table.Th>
                <Table.Th>Price</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {catalogLabs.map((l) => (
                <Table.Tr key={l.name}>
                  <Table.Td>
                    <Text fw={600} size="sm">
                      {l.name}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Text size="xs" c="dimmed">
                      {l.tat}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Text ff="monospace" size="sm">
                      {sym}
                      {l.price}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <ActionIcon
                      color="red"
                      variant="subtle"
                      aria-label={`Delete ${l.name}`}
                      onClick={() => removeCatalogLab(l.name)}
                    >
                      <IconTrash size={14} />
                    </ActionIcon>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Card>
      </SimpleGrid>
    </Stack>
  );
}
