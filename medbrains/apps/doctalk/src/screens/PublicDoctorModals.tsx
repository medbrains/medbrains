/**
 * Appointment booking and zero-commission UPI QR checkout modals for the public doctor page.
 */
import {
  Badge,
  Box,
  Button,
  Modal,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { IconBrandWhatsapp, IconCalendarEvent } from "@tabler/icons-react";
import { QRCodeSVG } from "qrcode.react";
import { buildUpiUri, buildWhatsAppUrl } from "../data/clinicalHelpers";
import type { ClinicProfile, MicroOffering } from "../store/clinicTypes";

export interface PublicDoctorModalsProps {
  profile: ClinicProfile;
  currencySymbol: string;
  bookOpened: boolean;
  onCloseBook: () => void;
  bookedToken: string | null;
  bookMode: "Video Telehealth" | "In-Clinic OPD";
  setBookMode: (v: "Video Telehealth" | "In-Clinic OPD") => void;
  bookName: string;
  setBookName: (v: string) => void;
  bookPhone: string;
  setBookPhone: (v: string) => void;
  bookAgeSex: string;
  setBookAgeSex: (v: string) => void;
  bookSlot: string;
  setBookSlot: (v: string) => void;
  bookNote: string;
  setBookNote: (v: string) => void;
  onConfirmBooking: (e: React.FormEvent) => void;
  payOpened: boolean;
  onClosePay: () => void;
  checkoutItem: MicroOffering | null;
}

/** Renders the booking and direct UPI QR checkout modals for a public clinic page. */
export function PublicDoctorModals({
  profile,
  currencySymbol,
  bookOpened,
  onCloseBook,
  bookedToken,
  bookMode,
  setBookMode,
  bookName,
  setBookName,
  bookPhone,
  setBookPhone,
  bookAgeSex,
  setBookAgeSex,
  bookSlot,
  setBookSlot,
  bookNote,
  setBookNote,
  onConfirmBooking,
  payOpened,
  onClosePay,
  checkoutItem,
}: PublicDoctorModalsProps) {
  return (
    <>
      <Modal
        opened={bookOpened}
        onClose={onCloseBook}
        centered
        title={<Text fw={700}>Book Appointment — {profile.name}</Text>}
      >
        {!bookedToken ? (
          <form onSubmit={onConfirmBooking}>
            <Stack gap="sm">
              <SegmentedControl
                fullWidth
                value={bookMode}
                onChange={(v) => setBookMode(v as "Video Telehealth" | "In-Clinic OPD")}
                data={["Video Telehealth", "In-Clinic OPD"]}
              />
              <TextInput
                label="Patient Full Name"
                placeholder="Enter your name"
                value={bookName}
                onChange={(e) => setBookName(e.currentTarget.value)}
                required
              />
              <SimpleGrid cols={2} spacing="xs">
                <TextInput
                  label="Mobile / WhatsApp"
                  placeholder="9876543210"
                  value={bookPhone}
                  onChange={(e) => setBookPhone(e.currentTarget.value)}
                  required
                />
                <TextInput
                  label="Age / Sex"
                  placeholder="e.g. 32M"
                  value={bookAgeSex}
                  onChange={(e) => setBookAgeSex(e.currentTarget.value)}
                />
              </SimpleGrid>
              <SegmentedControl
                fullWidth
                size="xs"
                value={bookSlot}
                onChange={setBookSlot}
                data={[
                  { label: `Morning (${profile.opdMorning})`, value: "Morning OPD" },
                  { label: `Evening (${profile.opdEvening})`, value: "Evening OPD" },
                ]}
              />
              <TextInput
                label="Reason for Visit"
                placeholder="Briefly describe your concern"
                value={bookNote}
                onChange={(e) => setBookNote(e.currentTarget.value)}
              />
              <Button type="submit" fullWidth leftSection={<IconCalendarEvent size={16} />}>
                Confirm {bookMode} Slot ({currencySymbol}
                {profile.consultFee})
              </Button>
            </Stack>
          </form>
        ) : (
          <Stack align="center" gap="sm">
            <Badge color="green" size="lg">
              Token {bookedToken} Reserved
            </Badge>
            <Text size="sm" ta="center">
              Your <strong>{bookMode}</strong> request ({bookSlot}) with{" "}
              <strong>{profile.doctor}</strong> is ready. Send the 1-tap WhatsApp message below to
              receive your video link or reception confirmation.
            </Text>
            <Button
              component="a"
              href={buildWhatsAppUrl(
                profile.phone ?? "",
                `Hello ${profile.name}, I booked ${bookMode} (${bookSlot}, Token ${bookedToken}) via docta.lk.\nPatient: ${bookName} (${bookAgeSex || "Adult"})\nMobile: ${bookPhone}\nReason: ${bookNote || "Consultation"}`,
              )}
              target="_blank"
              rel="noopener noreferrer"
              color="green"
              fullWidth
              leftSection={<IconBrandWhatsapp size={16} />}
            >
              Send Booking Confirmation on WhatsApp
            </Button>
          </Stack>
        )}
      </Modal>

      <Modal
        opened={payOpened}
        onClose={onClosePay}
        centered
        title={<Text fw={700}>{checkoutItem?.title ?? "Direct Clinic Payment"}</Text>}
      >
        {checkoutItem && (
          <Stack align="center" gap="sm">
            <Text size="sm" ta="center">
              Pay{" "}
              <strong>
                {currencySymbol}
                {checkoutItem.price}
              </strong>{" "}
              directly to <strong>{profile.name}</strong> (0% commission), then confirm on WhatsApp.
            </Text>
            <Box p="sm" bg="white" style={{ borderRadius: 8, border: "1px solid #dde2ea" }}>
              <QRCodeSVG
                value={buildUpiUri(
                  profile.upiId || "clinic@upi",
                  profile.name,
                  checkoutItem.price,
                  checkoutItem.title,
                )}
                size={200}
              />
            </Box>
            <Text size="xs" ff="monospace" c="dimmed">
              UPI ID: {profile.upiId || "Ask clinic on WhatsApp"}
            </Text>
            <Button
              component="a"
              href={buildWhatsAppUrl(
                profile.phone ?? "",
                `Hello ${profile.name}, I am booking/ordering "${checkoutItem.title}" (${currencySymbol}${checkoutItem.price}) via your docta.lk micro-website.`,
              )}
              target="_blank"
              rel="noopener noreferrer"
              color="green"
              fullWidth
              leftSection={<IconBrandWhatsapp size={16} />}
            >
              Confirm Booking / Order on WhatsApp
            </Button>
          </Stack>
        )}
      </Modal>
    </>
  );
}
