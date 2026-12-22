import { Anchor, Box, Group, Select, Stack, Text, TextInput, Title } from "@mantine/core";
import type { PublicBookingResponse } from "@medbrains/types";
import { IconExternalLink } from "@tabler/icons-react";
import { QRCodeSVG } from "qrcode.react";
import type { ReactNode } from "react";
import { Card } from "@/components/ui";
import {
  type groupByDepartment,
  isoDate,
  lastBookableDate,
  slotLabel,
} from "./public-booking-model";

/** Campaign-tagged marketing URL for clinics discovering MedBrains via patient booking pages. */
export const POWERED_BY_URL =
  "https://www.medbrains.in/clinic-token-management-system?utm_source=public_booking&utm_medium=powered_by";

/**
 * Subtle attribution footer shown on standalone clinic/hospital public booking pages.
 * Turns patient appointment traffic into direct, zero-commission MedBrains discovery.
 */
export function PublicBookingPoweredBy() {
  return (
    <Box component="footer" aria-label="Platform attribution" mt="auto" pt="md">
      <Group gap={6} justify="center" wrap="wrap">
        <Text size="xs" c="var(--mb-text-secondary)">
          Powered by
        </Text>
        <Anchor
          href={POWERED_BY_URL}
          target="_blank"
          rel="noopener noreferrer"
          size="xs"
          fw={600}
          style={{ display: "inline-flex", alignItems: "center", gap: 4, minHeight: 24 }}
        >
          <span>MedBrains</span>
          <IconExternalLink size={16} aria-hidden="true" />
        </Anchor>
        <Text size="xs" c="var(--mb-text-secondary)">
          · Standalone online booking &amp; offline-first Hospital OS
        </Text>
      </Group>
    </Box>
  );
}

/** Centered standalone layout frame for clinic appointment booking with platform attribution. */
export function PublicBookingFrame({ children }: { children: ReactNode }) {
  return (
    <Stack align="center" gap="md" p="lg" mx="auto" maw={520} mih="100vh">
      {children}
      <PublicBookingPoweredBy />
    </Stack>
  );
}

/** Confirmation card with kiosk check-in QR shown once an appointment is booked. */
export function PublicBookingConfirmation({ booking }: { booking: PublicBookingResponse }) {
  return (
    <Card w="100%">
      <Stack align="center" gap="sm" py="md">
        <Title order={3}>You are booked</Title>
        <Text size="lg" ta="center">
          {booking.doctor_name} · {booking.department_name}
        </Text>
        <Text size="xl" fw={700}>
          {booking.appointment_date} at {slotLabel(booking.slot_start)}
        </Text>
        <QRCodeSVG
          value={booking.qr_code_data}
          size={180}
          level="M"
          role="img"
          aria-label="Show this code at the check-in kiosk"
        />
        <Text size="sm" ta="center">
          Show this code at the check-in kiosk when you arrive.
        </Text>
        <Text size="xs" c="dimmed" ta="center">
          Take a screenshot — this page will not remember your booking.
        </Text>
      </Stack>
    </Card>
  );
}

/** Doctor selector and appointment date input for standalone public booking. */
export function PublicBookingDoctorDateFields({
  groups,
  doctorId,
  date,
  onDoctor,
  onDate,
}: {
  groups: ReturnType<typeof groupByDepartment>;
  doctorId: string | null;
  date: string;
  onDoctor: (value: string | null) => void;
  onDate: (value: string) => void;
}) {
  return (
    <>
      <Select
        label="Doctor"
        placeholder="Choose a department and doctor"
        value={doctorId}
        onChange={onDoctor}
        data={groups.map((g) => ({
          group: g.departmentName,
          items: g.doctors.map((e) => ({ value: e.doctor_id, label: e.doctor_name })),
        }))}
        searchable
        w="100%"
      />
      <TextInput
        label="Date"
        type="date"
        value={date}
        min={isoDate(new Date())}
        max={lastBookableDate(new Date())}
        onChange={(e) => onDate(e.currentTarget.value)}
        w="100%"
      />
    </>
  );
}
