/**
 * Workspace 11: Public Doctor Profile & Geo-Viral Patient Growth Hub.
 * 100% NMC / DCI / SLMC compliant: factual profiles, vernacular health education cards
 * (EN / TA / HI / SI), Google Business Profile copy kit, Reception + After-Hours Door QR
 * posters, Doctor-to-Doctor local referral invites, and docta.lk/find geo-directory link.
 */
import {
  Alert,
  Badge,
  Box,
  Button,
  Card,
  Code,
  CopyButton,
  Group,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import {
  IconAlertTriangle,
  IconBrandWhatsapp,
  IconCheck,
  IconCopy,
  IconExternalLink,
  IconMapPin,
  IconPrinter,
  IconQrcode,
  IconShare,
  IconShieldCheck,
  IconUserCircle,
} from "@tabler/icons-react";
import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";
import { buildWhatsAppUrl } from "../data/clinicalHelpers";
import { buildPublicDoctorUrl } from "../data/doctorUrls";
import {
  auditNmcCompliance,
  buildGoogleBusinessKit,
  buildVernacularHealthCard,
  type VernacularLang,
} from "../data/geoCompliance";
import { COUNTRY_PACKS, SPECIALTY_PACKS } from "../data/packs";
import { useClinicStore } from "../store/clinicStore";
import { DoctorGrowthKitCards } from "./DoctorGrowthKitCards";
import { DoctorGrowthOfferingsCard } from "./DoctorGrowthOfferingsCard";

export interface DoctorGrowthScreenProps {
  isCloudActive?: boolean;
  onRequireAuth?: () => void;
  onEditProfile: () => void;
  onPreviewPublicPage: () => void;
  onOpenFindDirectory: () => void;
  onPrintQrStandee: (publicUrl: string, bookingUrl: string, variant: "counter" | "door") => void;
}

/** Patient acquisition & doctor geo-viral promotion workspace inside DocTalk Mini-HIMS. */
export function DoctorGrowthScreen({
  isCloudActive = false,
  onRequireAuth,
  onEditProfile,
  onPreviewPublicPage,
  onOpenFindDirectory,
  onPrintQrStandee,
}: DoctorGrowthScreenProps) {
  const clinic = useClinicStore((s) => s.clinic);
  const catalogMeds = useClinicStore((s) => s.catalogMeds);
  const catalogLabs = useClinicStore((s) => s.catalogLabs);
  const offerings = useClinicStore((s) => s.offerings);
  const addOffering = useClinicStore((s) => s.addOffering);
  const removeOffering = useClinicStore((s) => s.removeOffering);
  const [eduLang, setEduLang] = useState<VernacularLang>("en");
  const [peerName, setPeerName] = useState("");
  const [peerPhone, setPeerPhone] = useState("");
  const [itemKind, setItemKind] = useState<"service" | "course" | "product">("service");
  const [itemTitle, setItemTitle] = useState("");
  const [itemDesc, setItemDesc] = useState("");
  const [itemPrice, setItemPrice] = useState<number | string>(500);
  const [itemTag, setItemTag] = useState("In-Clinic / Video");

  /** Adds a new service, health course, or OTC wellness item to the public clinic micro-website. */
  function handleAddOffering(e: React.FormEvent) {
    e.preventDefault();
    if (!itemTitle.trim()) return;
    addOffering({
      kind: itemKind,
      title: itemTitle.trim(),
      description: itemDesc.trim() || "Available directly through our clinic.",
      price: Number(itemPrice) || 0,
      tag:
        itemTag.trim() ||
        (itemKind === "course" ? "Course" : itemKind === "product" ? "OTC Kit" : "Service"),
    });
    setItemTitle("");
    setItemDesc("");
  }

  const pack = COUNTRY_PACKS[clinic.country];
  const spec = SPECIALTY_PACKS[clinic.specialty];
  const publicUrl = buildPublicDoctorUrl(clinic);
  const bookingUrl = publicUrl;
  const nmcIssues = auditNmcCompliance(clinic.bio ?? "");
  const hasGps = typeof clinic.lat === "number" && typeof clinic.lng === "number";
  const hasReg = Boolean(clinic.regNumber?.trim());
  const area = [clinic.locality, clinic.city, clinic.postalCode].filter(Boolean).join(", ");

  const gbpKit = buildGoogleBusinessKit(
    clinic,
    [spec.title, ...catalogLabs.map((l) => l.name), ...catalogMeds.slice(0, 4).map((m) => m.name)],
    publicUrl,
  );
  const eduCard = buildVernacularHealthCard(eduLang, clinic, publicUrl);

  const peerInviteMsg =
    `Hello ${peerName.trim() || "Doctor / Colleague"}, I am ${clinic.doctor} at ${clinic.name}${area ? ` (${area})` : ""}. ` +
    `We use DocTalk (docta.lk) for digital referrals, e-Rx, and nearby patient discovery (100% free, zero commissions). ` +
    `Claim your clinic's free page in 60s so we can exchange digital referrals cleanly: https://docta.lk`;

  return (
    <Stack gap="md">
      <Group justify="space-between" wrap="wrap">
        <Box>
          <Text size="xs" ff="monospace" fw={700} c="blue" tt="uppercase">
            NMC / DCI / SLMC Compliant Geo-Viral Growth Hub
          </Text>
          <Title order={2}>Promote {clinic.name} &amp; Reach Nearby Patients</Title>
        </Box>
        <Group gap="xs" wrap="wrap">
          <Button
            variant="default"
            leftSection={<IconMapPin size={16} />}
            onClick={onOpenFindDirectory}
          >
            Open docta.lk/find
          </Button>
          <Button
            variant="default"
            leftSection={<IconUserCircle size={16} />}
            onClick={onEditProfile}
          >
            Edit Profile, GPS &amp; Signature
          </Button>
          <Button leftSection={<IconExternalLink size={16} />} onClick={onPreviewPublicPage}>
            Preview Public Page
          </Button>
        </Group>
      </Group>

      <Alert
        color={nmcIssues.length === 0 && hasReg && hasGps ? "green" : "blue"}
        variant="light"
        icon={
          nmcIssues.length > 0 ? <IconAlertTriangle size={18} /> : <IconShieldCheck size={18} />
        }
        title={
          nmcIssues.length === 0 && hasReg && hasGps
            ? "100% NMC / DCI / SLMC Compliant & Geo-Ready"
            : "Complete 2 Quick Steps to Rank Higher in Nearby Patient Search"
        }
      >
        <Group gap="xs" wrap="wrap">
          <Badge color={hasReg ? "green" : "orange"} variant="light">
            {hasReg ? `Reg # Verified (${clinic.regNumber})` : "Add Council Reg #"}
          </Badge>
          <Badge color={hasGps ? "green" : "orange"} variant="light">
            {hasGps ? `GPS Pinned (${clinic.lat}, ${clinic.lng})` : "Pin Clinic GPS Location"}
          </Badge>
          <Badge color={nmcIssues.length === 0 ? "green" : "red"} variant="light">
            {nmcIssues.length === 0
              ? "Zero Banned Promotional Claims"
              : `${nmcIssues.length} Banned Claim(s) in Bio`}
          </Badge>
          <Badge
            color={isCloudActive && clinic.publicEnabled !== false ? "green" : "orange"}
            variant="light"
          >
            {isCloudActive && clinic.publicEnabled !== false
              ? "Live on docta.lk/find"
              : "Sign in to publish on docta.lk/find"}
          </Badge>
          {!isCloudActive && onRequireAuth && (
            <Button size="compact-xs" variant="filled" onClick={onRequireAuth}>
              Sign In to Publish
            </Button>
          )}
          {(!hasReg || !hasGps || nmcIssues.length > 0) && (
            <Button size="compact-xs" variant="light" onClick={onEditProfile}>
              Fix in Profile →
            </Button>
          )}
        </Group>
      </Alert>

      <DoctorGrowthOfferingsCard
        clinicCode={clinic.code}
        currencySymbol={pack.symbol}
        offerings={offerings}
        itemKind={itemKind}
        setItemKind={setItemKind}
        setItemTag={setItemTag}
        itemTitle={itemTitle}
        setItemTitle={setItemTitle}
        itemDesc={itemDesc}
        setItemDesc={setItemDesc}
        itemPrice={itemPrice}
        setItemPrice={setItemPrice}
        onAddOffering={handleAddOffering}
        onRemoveOffering={removeOffering}
        onPreviewPublicPage={onPreviewPublicPage}
      />

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
        <Card withBorder padding="lg" radius="md">
          <Stack gap="sm">
            <Group justify="space-between">
              <Group gap="xs">
                <IconShare size={18} />
                <Text fw={700}>Shareable Doctor Link (Family &amp; RWA WhatsApp Loop)</Text>
              </Group>
              <Badge color="green" variant="light">
                Zero Ads
              </Badge>
            </Group>
            <Text size="xs" c="dimmed">
              Every e-Rx and WhatsApp visit summary links back here so patients can forward your
              verified timings ({clinic.opdMorning}) and fee ({pack.symbol}
              {clinic.consultFee}) in neighborhood &amp; family WhatsApp groups.
            </Text>
            <Code block style={{ wordBreak: "break-all" }}>
              {publicUrl}
            </Code>
            <Group gap="xs" wrap="wrap">
              <CopyButton value={publicUrl}>
                {({ copied, copy }) => (
                  <Button
                    size="xs"
                    leftSection={copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                    color={copied ? "green" : undefined}
                    onClick={copy}
                  >
                    {copied ? "Copied Link" : "Copy Public Link"}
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
                Share on WhatsApp
              </Button>
            </Group>
          </Stack>
        </Card>

        <Card withBorder padding="lg" radius="md">
          <Group justify="space-between" align="flex-start" wrap="nowrap" gap="md">
            <Stack gap="xs" style={{ flex: 1 }}>
              <Group gap="xs">
                <IconQrcode size={18} />
                <Text fw={700}>Printable Clinic QR Posters (A4 PDF)</Text>
              </Group>
              <Text size="xs" c="dimmed">
                Place the Reception QR on your counter and the After-Hours Door QR outside your
                clinic gate to capture walk-ins even after closing hours.
              </Text>
              <Group gap="xs" wrap="wrap" mt={4}>
                <Button
                  size="xs"
                  leftSection={<IconPrinter size={14} />}
                  onClick={() => onPrintQrStandee(publicUrl, bookingUrl, "counter")}
                >
                  Reception QR Poster
                </Button>
                <Button
                  size="xs"
                  variant="default"
                  leftSection={<IconPrinter size={14} />}
                  onClick={() => onPrintQrStandee(publicUrl, bookingUrl, "door")}
                >
                  After-Hours Door QR
                </Button>
              </Group>
            </Stack>
            <Box
              p="xs"
              bg="white"
              style={{ borderRadius: 8, border: "1px solid var(--mantine-color-default-border)" }}
            >
              <QRCodeSVG value={publicUrl} size={112} />
            </Box>
          </Group>
        </Card>
      </SimpleGrid>

      <DoctorGrowthKitCards
        areaLabel={clinic.locality || clinic.city || "your area"}
        eduLang={eduLang}
        setEduLang={setEduLang}
        eduCard={eduCard}
        gbpKit={gbpKit}
        peerName={peerName}
        setPeerName={setPeerName}
        peerPhone={peerPhone}
        setPeerPhone={setPeerPhone}
        peerInviteMsg={peerInviteMsg}
      />
    </Stack>
  );
}
