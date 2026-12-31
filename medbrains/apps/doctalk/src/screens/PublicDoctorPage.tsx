/**
 * Public Zero-Commission Clinic Micro-Website & Storefront (https://docta.lk/dr/<slug>).
 * Lets patients view verified doctor credentials, book OPD/Video slots, avail services,
 * enroll in patient health courses, and order OTC clinic care kits with instant UPI QR
 * payment and WhatsApp confirmation — 0% platform commission.
 */
import {
  Anchor,
  Avatar,
  Badge,
  Box,
  Button,
  Card,
  Container,
  Divider,
  Group,
  Paper,
  SimpleGrid,
  Stack,
  Tabs,
  Text,
  Title,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import {
  IconArrowLeft,
  IconBook,
  IconBrandWhatsapp,
  IconCalendarEvent,
  IconClock,
  IconMapPin,
  IconShieldCheck,
  IconShoppingBag,
  IconStethoscope,
  IconVideo,
} from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { buildWhatsAppUrl } from "../data/clinicalHelpers";
import { buildPublicDoctorUrl } from "../data/doctorUrls";
import { buildDoctorJsonLd } from "../data/geoCompliance";
import {
  COUNTRY_PACKS,
  type CountryCode,
  SPECIALTY_PACKS,
  type SpecialtySystem,
} from "../data/packs";
import {
  extractDoctorSlug,
  fetchPublicDoctorBySlug,
  type PublicDirectoryDoctor,
} from "../services/directory.service";
import { useClinicStore } from "../store/clinicStore";
import type { ClinicProfile, MicroOffering } from "../store/clinicTypes";
import { PublicDoctorModals } from "./PublicDoctorModals";
import { PublicOfferingGrid } from "./PublicOfferingGrid";

export interface PublicDoctorPageProps {
  onBackToDashboard?: () => void;
}

/** Resolves public doctor profile fields from URL query params with store fallback. */
function resolvePublicProfile(fallback: ClinicProfile) {
  if (typeof window === "undefined") return fallback;
  const qs = new URLSearchParams(window.location.search);
  const name = qs.get("n")?.trim();
  if (!name) return fallback;
  const rawCountry = qs.get("c")?.trim().toUpperCase() as CountryCode | undefined;
  const rawSpec = qs.get("s")?.trim().toLowerCase() as SpecialtySystem | undefined;
  return {
    ...fallback,
    name,
    doctor: qs.get("d")?.trim() || fallback.doctor,
    qualification: qs.get("q")?.trim() || fallback.qualification,
    locality: qs.get("loc")?.trim() || fallback.locality,
    city: qs.get("city")?.trim() || fallback.city,
    phone: qs.get("p")?.trim() || fallback.phone,
    opdMorning: qs.get("m")?.trim() || fallback.opdMorning,
    opdEvening: qs.get("e")?.trim() || fallback.opdEvening,
    consultFee: Number(qs.get("f")) || fallback.consultFee,
    country: rawCountry && COUNTRY_PACKS[rawCountry] ? rawCountry : fallback.country,
    specialty: rawSpec && SPECIALTY_PACKS[rawSpec] ? rawSpec : fallback.specialty,
  };
}

/** Overlays published `/api/public/doctors` fields onto the clinic fallback profile. */
function mergeRemoteProfile(base: ClinicProfile, remote: PublicDirectoryDoctor): ClinicProfile {
  const rawCountry = remote.country?.trim().toUpperCase() as CountryCode | undefined;
  const rawSpec = remote.specialty?.trim().toLowerCase() as SpecialtySystem | undefined;
  return {
    ...base,
    code: remote.code || base.code,
    name: remote.name || base.name,
    doctor: remote.doctor || base.doctor,
    qualification: remote.qualification || base.qualification,
    regNumber: remote.regNumber ?? base.regNumber,
    specialty: rawSpec && SPECIALTY_PACKS[rawSpec] ? rawSpec : base.specialty,
    country: rawCountry && COUNTRY_PACKS[rawCountry] ? rawCountry : base.country,
    city: remote.city || base.city,
    locality: remote.locality || base.locality,
    phone: remote.phone || base.phone,
    consultFee: remote.consultFee ?? base.consultFee,
    opdMorning: remote.opdMorning || base.opdMorning,
    opdEvening: remote.opdEvening || base.opdEvening,
  };
}

/** Public patient-facing clinic micro-website with Services, Courses, and OTC Products. */
export function PublicDoctorPage({ onBackToDashboard }: PublicDoctorPageProps) {
  const storeClinic = useClinicStore((s) => s.clinic);
  const offerings = useClinicStore((s) => s.offerings);
  const addVisit = useClinicStore((s) => s.addVisit);
  const [remoteDoctor, setRemoteDoctor] = useState<PublicDirectoryDoctor | null>(null);
  const [checkoutItem, setCheckoutItem] = useState<MicroOffering | null>(null);
  const [payOpened, { open: openPay, close: closePay }] = useDisclosure(false);
  const [bookOpened, { open: openBook, close: closeBook }] = useDisclosure(false);
  const [bookName, setBookName] = useState("");
  const [bookPhone, setBookPhone] = useState("");
  const [bookAgeSex, setBookAgeSex] = useState("");
  const [bookMode, setBookMode] = useState<"Video Telehealth" | "In-Clinic OPD">(
    "Video Telehealth",
  );
  const [bookSlot, setBookSlot] = useState("Morning OPD");
  const [bookNote, setBookNote] = useState("");
  const [bookedToken, setBookedToken] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const slug = extractDoctorSlug(window.location.pathname);
    if (!slug) return;
    const controller = new AbortController();
    fetchPublicDoctorBySlug(slug, controller.signal)
      .then((doc) => {
        if (doc) setRemoteDoctor(doc);
      })
      .catch(() => {
        // Keep local/query fallback silently when offline or aborted.
      });
    return () => controller.abort();
  }, []);

  const hydratedBase = remoteDoctor ? mergeRemoteProfile(storeClinic, remoteDoctor) : storeClinic;
  const profile = resolvePublicProfile(hydratedBase);
  const pack = COUNTRY_PACKS[profile.country];
  const spec = SPECIALTY_PACKS[profile.specialty];
  const area = [profile.locality, profile.city].filter(Boolean).join(", ");

  /** Confirms a zero-commission appointment slot directly on docta.lk without dead external redirects. */
  function handleConfirmBooking(e: React.FormEvent) {
    e.preventDefault();
    if (!bookName.trim() || !bookPhone.trim()) return;
    const created = addVisit({
      patient: bookName.trim(),
      ageSex: bookAgeSex.trim() || "Adult",
      phone: bookPhone.trim(),
      complaint: `[${bookMode} · ${bookSlot}] ${bookNote.trim() || "Consultation booking"}`,
      allergies: [],
    });
    setBookedToken(created.token);
    notifications.show({
      title: `Slot Requested (${created.token})`,
      message: "Send the WhatsApp confirmation below to lock your appointment with the clinic.",
      color: "green",
    });
  }
  const initials = profile.doctor
    .replace(/^Dr\.?\s*/i, "")
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  const services = offerings.filter((o) => o.kind === "service");
  const courses = offerings.filter((o) => o.kind === "course");
  const products = offerings.filter((o) => o.kind === "product");
  const jsonLd = buildDoctorJsonLd(profile, buildPublicDoctorUrl(profile)).replace(/</g, "\\u003c");

  useEffect(() => {
    const script = document.createElement("script");
    script.type = "application/ld+json";
    script.textContent = jsonLd;
    document.head.appendChild(script);
    return () => {
      script.remove();
    };
  }, [jsonLd]);

  return (
    <Box py="xl">
      <Container size="md">
        <Stack gap="md">
          {onBackToDashboard && (
            <Group justify="space-between">
              <Button
                size="xs"
                variant="subtle"
                leftSection={<IconArrowLeft size={14} />}
                onClick={onBackToDashboard}
              >
                Back to Clinic Dashboard
              </Button>
              <Badge color="green" variant="light">
                Live Micro-Website Preview
              </Badge>
            </Group>
          )}

          <Card withBorder shadow="sm" padding="xl" radius="md">
            <Stack gap="md">
              <Group justify="space-between" align="flex-start" wrap="wrap" gap="md">
                <Group align="flex-start" gap="md">
                  <Avatar size={72} radius="md" color="blue">
                    {initials || "DR"}
                  </Avatar>
                  <Stack gap={4}>
                    <Group gap="xs">
                      <Title order={2}>{profile.name}</Title>
                      {profile.regNumber?.trim() && (
                        <Badge
                          color="green"
                          variant="light"
                          leftSection={<IconShieldCheck size={12} />}
                        >
                          Reg. Listed
                        </Badge>
                      )}
                    </Group>
                    <Text fw={600} size="md">
                      {profile.doctor} {profile.qualification ? `· ${profile.qualification}` : ""}
                    </Text>
                    <Group gap="xs" wrap="wrap">
                      <Badge variant="default" leftSection={<IconStethoscope size={12} />}>
                        {spec.title}
                      </Badge>
                      {area && (
                        <Badge variant="default" leftSection={<IconMapPin size={12} />}>
                          {area}
                        </Badge>
                      )}
                      {profile.regNumber && <Badge variant="light">Reg: {profile.regNumber}</Badge>}
                    </Group>
                  </Stack>
                </Group>

                <Paper withBorder p="sm" radius="sm" ta="right">
                  <Text size="xs" c="dimmed">
                    Consultation Fee
                  </Text>
                  <Title order={3}>
                    {pack.symbol}
                    {profile.consultFee}
                  </Title>
                  <Text size="xs" c="green" fw={600}>
                    Zero platform booking fee
                  </Text>
                </Paper>
              </Group>

              {profile.bio && (
                <Text size="sm" c="dimmed">
                  {profile.bio}
                </Text>
              )}

              <Group gap="sm" wrap="wrap">
                <Button
                  size="sm"
                  leftSection={<IconCalendarEvent size={16} />}
                  onClick={() => {
                    setBookedToken(null);
                    openBook();
                  }}
                >
                  Book Video / OPD Slot
                </Button>
                {profile.phone && (
                  <Button
                    component="a"
                    href={buildWhatsAppUrl(
                      profile.phone,
                      `Hello ${profile.name}, I would like to book an appointment with ${profile.doctor}.`,
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    size="sm"
                    color="green"
                    variant="light"
                    leftSection={<IconBrandWhatsapp size={16} />}
                  >
                    WhatsApp Clinic
                  </Button>
                )}
              </Group>

              <Tabs defaultValue="services" mt="xs">
                <Tabs.List>
                  <Tabs.Tab value="services" leftSection={<IconStethoscope size={14} />}>
                    Avail Services ({services.length})
                  </Tabs.Tab>
                  <Tabs.Tab value="courses" leftSection={<IconBook size={14} />}>
                    Health Courses ({courses.length})
                  </Tabs.Tab>
                  <Tabs.Tab value="products" leftSection={<IconShoppingBag size={14} />}>
                    Care Items ({products.length})
                  </Tabs.Tab>
                  <Tabs.Tab value="timings" leftSection={<IconClock size={14} />}>
                    Timings &amp; Info
                  </Tabs.Tab>
                </Tabs.List>

                <Tabs.Panel value="services">
                  <PublicOfferingGrid
                    profile={profile}
                    currencySymbol={pack.symbol}
                    items={services}
                    actionLabel={"Avail Service"}
                    onSelectItem={(item) => {
                      setCheckoutItem(item);
                      openPay();
                    }}
                  />
                </Tabs.Panel>

                <Tabs.Panel value="courses">
                  <PublicOfferingGrid
                    profile={profile}
                    currencySymbol={pack.symbol}
                    items={courses}
                    actionLabel={"Enroll Now"}
                    onSelectItem={(item) => {
                      setCheckoutItem(item);
                      openPay();
                    }}
                  />
                </Tabs.Panel>

                <Tabs.Panel value="products">
                  <Text size="xs" c="dimmed" mt="xs">
                    OTC wellness &amp; home-care items only. Prescription medicines require a valid
                    clinician e-Rx.
                  </Text>
                  <PublicOfferingGrid
                    profile={profile}
                    currencySymbol={pack.symbol}
                    items={products}
                    actionLabel={"Order Item"}
                    onSelectItem={(item) => {
                      setCheckoutItem(item);
                      openPay();
                    }}
                  />
                </Tabs.Panel>

                <Tabs.Panel value="timings" pt="sm">
                  <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
                    <Paper withBorder p="sm" radius="sm">
                      <Group gap="xs" mb={4}>
                        <IconClock size={16} />
                        <Text size="sm" fw={700}>
                          OPD &amp; Telehealth Timings
                        </Text>
                      </Group>
                      <Text size="xs">Morning: {profile.opdMorning}</Text>
                      <Text size="xs">Evening: {profile.opdEvening}</Text>
                    </Paper>
                    <Paper withBorder p="sm" radius="sm">
                      <Group gap="xs" mb={4}>
                        <IconVideo size={16} />
                        <Text size="sm" fw={700}>
                          Consultation Modes
                        </Text>
                      </Group>
                      <Text size="xs">
                        In-Clinic OPD · Video Telehealth (Google Meet / Browser)
                      </Text>
                      {profile.languages && (
                        <Text size="xs" c="dimmed">
                          Languages: {profile.languages}
                        </Text>
                      )}
                    </Paper>
                  </SimpleGrid>
                </Tabs.Panel>
              </Tabs>

              <Divider />

              <Group justify="space-between" wrap="wrap">
                <Text size="xs" c="dimmed">
                  Powered by <strong>DocTalk (docta.lk)</strong> · MedBrains Hospital OS
                </Text>
                <Anchor href="https://docta.lk" size="xs" fw={600}>
                  Launch your free clinic micro-website in 60s →
                </Anchor>
              </Group>
            </Stack>
          </Card>
        </Stack>
      </Container>

      <PublicDoctorModals
        profile={profile}
        currencySymbol={pack.symbol}
        bookOpened={bookOpened}
        onCloseBook={closeBook}
        bookedToken={bookedToken}
        bookMode={bookMode}
        setBookMode={setBookMode}
        bookName={bookName}
        setBookName={setBookName}
        bookPhone={bookPhone}
        setBookPhone={setBookPhone}
        bookAgeSex={bookAgeSex}
        setBookAgeSex={setBookAgeSex}
        bookSlot={bookSlot}
        setBookSlot={setBookSlot}
        bookNote={bookNote}
        setBookNote={setBookNote}
        onConfirmBooking={handleConfirmBooking}
        payOpened={payOpened}
        onClosePay={closePay}
        checkoutItem={checkoutItem}
      />
    </Box>
  );
}
