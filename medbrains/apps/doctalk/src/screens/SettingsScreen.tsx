/**
 * Workspace 10: Hospital Settings, Country Packs, AYUSH/Allopathy Specialty Packs,
 * Billing Setup, OPD Slot Schedule, Waiting-Room Token Display, and 1-Line EasyBook Embed.
 */
import {
  Badge,
  Button,
  Card,
  Group,
  NumberInput,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconCheck,
  IconCloudUpload,
  IconLogin,
  IconLogout,
  IconPackageImport,
} from "@tabler/icons-react";
import { useState } from "react";
import {
  COUNTRY_PACKS,
  type CountryCode,
  SPECIALTY_PACKS,
  type SpecialtySystem,
} from "../data/packs";
import { useClinicStore } from "../store/clinicStore";
import { DEFAULT_TELEHEALTH_SETTINGS, type TelehealthSettings } from "../store/clinicTypes";
import { SettingsIntegrationsCards } from "./SettingsIntegrationsCards";

export interface SettingsScreenProps {
  isCloudActive?: boolean;
  sessionState?: "checking" | "verified" | "expired" | "offline";
  signedInUser?: string;
  onRequireAuth?: () => void;
  onManualSync?: () => void;
  onSignOut?: () => void;
  onOpenTokenTv: () => void;
  onJumpToCatalog: () => void;
}

/** Hospital configuration screen synced with MedBrains Country Packs and AYUSH formulary packs. */
export function SettingsScreen({
  isCloudActive = false,
  sessionState = "offline",
  signedInUser = "",
  onRequireAuth,
  onManualSync,
  onSignOut,
  onOpenTokenTv,
  onJumpToCatalog,
}: SettingsScreenProps) {
  const clinic = useClinicStore((s) => s.clinic);
  const updateClinic = useClinicStore((s) => s.updateClinic);
  const applySpecialtyPack = useClinicStore((s) => s.applySpecialtyPack);
  const restoreBackup = useClinicStore((s) => s.restoreBackup);

  const [name, setName] = useState(clinic.name);
  const [doctor, setDoctor] = useState(clinic.doctor);
  const [upiId, setUpiId] = useState(clinic.upiId === "citycare@upi" ? "" : clinic.upiId || "");
  const [country, setCountry] = useState<CountryCode>(clinic.country);
  const [specialty, setSpecialty] = useState<SpecialtySystem>(clinic.specialty);
  const [consultFee, setConsultFee] = useState<number | string>(clinic.consultFee);
  const [taxRate, setTaxRate] = useState<number | string>(clinic.taxRate);
  const [invoicePrefix, setInvoicePrefix] = useState(clinic.invoicePrefix);
  const [payModes, setPayModes] = useState(clinic.payModes);
  const [opdMorning, setOpdMorning] = useState(clinic.opdMorning);
  const [opdEvening, setOpdEvening] = useState(clinic.opdEvening);
  const [slotMinutes, setSlotMinutes] = useState<number | string>(clinic.slotMinutes);
  const [maxWalkins, setMaxWalkins] = useState<number | string>(clinic.maxWalkins);
  const [tele, setTele] = useState<TelehealthSettings>({
    ...DEFAULT_TELEHEALTH_SETTINGS,
    ...(clinic.telehealth ?? {}),
  });

  const pack = COUNTRY_PACKS[country];
  const embedSnippet = `<script src="https://docta.lk/easybook.js" data-server="https://api.docta.lk" data-hospital="${clinic.code}" data-mode="button"></script>`;
  const meetAddonManifest = JSON.stringify(
    {
      addOns: {
        common: {
          name: `DocTalk EMR (${clinic.name})`,
          logoUrl: "https://app.docta.lk/logo.png",
        },
        meet: {
          web: {
            sidePanelUri: "https://app.docta.lk/meet-addon",
            addOnOrigins: ["https://app.docta.lk", "https://docta.lk"],
          },
        },
      },
    },
    null,
    2,
  );

  /** Saves clinic profile, billing settings, country pack, and OPD slot rules. */
  function handleSave() {
    updateClinic({
      name: name.trim() || clinic.name,
      doctor: doctor.trim() || clinic.doctor,
      country,
      specialty,
      consultFee: Number(consultFee) || 0,
      taxRate: Number(taxRate) || 0,
      invoicePrefix: invoicePrefix.trim() || "DT-INV-",
      payModes: payModes.trim() || pack.payModes,
      upiId: upiId.trim(),
      opdMorning: opdMorning.trim(),
      opdEvening: opdEvening.trim(),
      slotMinutes: Number(slotMinutes) || 15,
      maxWalkins: Number(maxWalkins) || 20,
      telehealth: tele,
    });
    notifications.show({
      title: "Hospital settings saved",
      message: `${name} updated (${pack.name} · ${SPECIALTY_PACKS[specialty].title}).`,
      color: "green",
      icon: <IconCheck size={16} />,
    });
  }

  return (
    <Stack gap="md">
      <Group justify="space-between" wrap="wrap">
        <div>
          <Text size="xs" ff="monospace" fw={700} c="blue" tt="uppercase">
            MedBrains Country Packs · AYUSH &amp; Allopathy · Billing Setup
          </Text>
          <Title order={2}>Hospital Settings, OPD Slots &amp; EasyBook Embed</Title>
        </div>
        <Button leftSection={<IconCheck size={16} />} onClick={handleSave}>
          Save Settings
        </Button>
      </Group>

      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
        <Card withBorder padding="md">
          <Stack gap="sm">
            <Title order={4}>Country Pack &amp; Regulatory Profile</Title>
            <Select
              label="Country Pack (Synced from MedBrains Core)"
              value={country}
              onChange={(v) => {
                const next = (v as CountryCode) ?? "IN";
                const nextPack = COUNTRY_PACKS[next];
                setCountry(next);
                setConsultFee(Number(nextPack.defaultFee));
                setTaxRate(Number(nextPack.defaultTax));
                setPayModes(nextPack.payModes);
              }}
              data={Object.values(COUNTRY_PACKS).map((p) => ({
                value: p.code,
                label: `${p.name} (${p.code}) · ${p.currency} ${p.symbol.trim()} · ${p.taxLabel}`,
              }))}
            />
            <Card withBorder padding="sm">
              <Text size="xs" ff="monospace" fw={700} c="dimmed">
                STATUTORY FOOTER APPLIED TO PRINTABLES
              </Text>
              <Text size="sm" mt={4}>
                Health ID: <strong>{pack.healthId}</strong> · Regulator:{" "}
                <strong>{pack.regulator}</strong> · Privacy: <strong>{pack.privacyLaw}</strong>
              </Text>
            </Card>

            <Title order={4} mt="xs">
              Medical System &amp; Specialty Pack
            </Title>
            <Select
              label="Clinic Specialty (Allopathy + AYUSH)"
              value={specialty}
              onChange={(v) => setSpecialty((v as SpecialtySystem) ?? "allopathy")}
              data={Object.values(SPECIALTY_PACKS).map((sp) => ({
                value: sp.key,
                label: sp.title,
              }))}
            />
            <Button
              variant="light"
              leftSection={<IconPackageImport size={16} />}
              onClick={() => {
                applySpecialtyPack(specialty);
                notifications.show({
                  title: "Specialty pack loaded",
                  message: `Loaded ${SPECIALTY_PACKS[specialty].title} formulary & therapies into Catalog.`,
                  color: "green",
                });
                onJumpToCatalog();
              }}
            >
              Load Specialty Formulary &amp; Therapies into Catalog
            </Button>
          </Stack>
        </Card>

        <Card withBorder padding="md">
          <Stack gap="sm">
            <Title order={4}>Clinic Identity &amp; Billing Setup</Title>
            <SimpleGrid cols={2} spacing="sm">
              <NumberInput
                label={`Default Consult Fee (${pack.symbol.trim()})`}
                value={consultFee}
                onChange={setConsultFee}
                min={0}
              />
              <NumberInput
                label={`${pack.taxLabel} Tax Rate %`}
                value={taxRate}
                onChange={setTaxRate}
                min={0}
                max={28}
              />
              <TextInput
                label="Invoice Prefix"
                value={invoicePrefix}
                onChange={(e) => setInvoicePrefix(e.currentTarget.value)}
              />
              <TextInput
                label="Accepted Payment Modes"
                value={payModes}
                onChange={(e) => setPayModes(e.currentTarget.value)}
              />
            </SimpleGrid>
            <TextInput
              label="Clinic / Hospital Display Name"
              value={name}
              onChange={(e) => setName(e.currentTarget.value)}
            />
            <TextInput
              label="Clinic UPI ID (for Instant Billing QR Code)"
              placeholder="e.g. citycare@okaxis"
              value={upiId}
              onChange={(e) => setUpiId(e.currentTarget.value)}
            />
            <TextInput
              label="Signing Clinician & Registration No"
              value={doctor}
              onChange={(e) => setDoctor(e.currentTarget.value)}
            />
            <Card withBorder padding="sm">
              <Group justify="space-between" wrap="wrap" gap="xs">
                <div>
                  <Group gap="xs">
                    <Text size="xs" fw={700}>
                      DocTalk Cloud Account
                    </Text>
                    <Badge
                      size="xs"
                      variant="dot"
                      color={
                        isCloudActive ? "green" : sessionState === "expired" ? "orange" : "gray"
                      }
                    >
                      {isCloudActive
                        ? "Connected"
                        : sessionState === "expired"
                          ? "Session Expired"
                          : "Offline"}
                    </Badge>
                  </Group>
                  <Text size="xs" c="dimmed" mt={2}>
                    Clinic Code: <strong>{clinic.code}</strong>
                    {signedInUser ? ` · Signed in as ${signedInUser}` : ""}
                  </Text>
                </div>
                <Group gap="xs">
                  {isCloudActive ? (
                    <>
                      <Button
                        size="xs"
                        variant="light"
                        leftSection={<IconCloudUpload size={14} />}
                        onClick={onManualSync}
                      >
                        Sync Now
                      </Button>
                      <Button
                        size="xs"
                        variant="subtle"
                        color="red"
                        leftSection={<IconLogout size={14} />}
                        onClick={onSignOut}
                      >
                        Sign Out
                      </Button>
                    </>
                  ) : (
                    <Button size="xs" leftSection={<IconLogin size={14} />} onClick={onRequireAuth}>
                      {sessionState === "expired" ? "Reconnect Session" : "Sign In"}
                    </Button>
                  )}
                </Group>
              </Group>
            </Card>
          </Stack>
        </Card>
      </SimpleGrid>

      <SettingsIntegrationsCards
        clinicCode={clinic.code}
        opdMorning={opdMorning}
        setOpdMorning={setOpdMorning}
        opdEvening={opdEvening}
        setOpdEvening={setOpdEvening}
        slotMinutes={slotMinutes}
        setSlotMinutes={setSlotMinutes}
        maxWalkins={maxWalkins}
        setMaxWalkins={setMaxWalkins}
        tele={tele}
        setTele={setTele}
        meetAddonManifest={meetAddonManifest}
        embedSnippet={embedSnippet}
        onOpenTokenTv={onOpenTokenTv}
        restoreBackup={restoreBackup}
      />
    </Stack>
  );
}
