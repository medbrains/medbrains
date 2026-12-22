import { describe, expect, it } from "vitest";
import { render, screen } from "@/test/test-utils";
import {
  POWERED_BY_URL,
  PublicBookingConfirmation,
  PublicBookingDoctorDateFields,
  PublicBookingFrame,
  PublicBookingPoweredBy,
} from "./PublicBookingPoweredBy";

describe("PublicBookingPoweredBy", () => {
  it("renders a secure attribution link pointing to MedBrains standalone booking", () => {
    render(<PublicBookingPoweredBy />);

    const footer = screen.getByRole("contentinfo", { name: "Platform attribution" });
    expect(footer).toBeTruthy();

    const link = screen.getByRole("link", { name: "MedBrains" });
    expect(link.getAttribute("href")).toBe(POWERED_BY_URL);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(screen.getByText(/Standalone online booking & offline-first Hospital OS/i)).toBeTruthy();
  });

  it("wraps standalone booking content inside PublicBookingFrame with attribution footer", () => {
    render(
      <PublicBookingFrame>
        <span>Book Appointment</span>
      </PublicBookingFrame>,
    );

    expect(screen.getByText("Book Appointment")).toBeTruthy();
    expect(screen.getByRole("link", { name: "MedBrains" })).toBeTruthy();
  });

  it("renders booking confirmation with doctor, slot, and kiosk QR code", () => {
    render(
      <PublicBookingConfirmation
        booking={{
          appointment_id: "apt-1",
          appointment_date: "2026-12-23",
          slot_start: "10:30",
          slot_end: "10:45",
          doctor_name: "Dr. Meera Nair",
          department_name: "Cardiology",
          qr_code_data: "MB-APT-1",
        }}
      />,
    );
    expect(screen.getByText("You are booked")).toBeTruthy();
    expect(screen.getByText("Dr. Meera Nair · Cardiology")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Show this code at the check-in kiosk" })).toBeTruthy();
  });

  it("renders doctor and date inputs inside PublicBookingDoctorDateFields", () => {
    render(
      <PublicBookingDoctorDateFields
        groups={[
          {
            departmentName: "Cardiology",
            doctors: [
              {
                doctor_id: "d1",
                doctor_name: "Dr. Rao",
                department_id: "dep1",
                department_name: "Cardiology",
              },
            ],
          },
        ]}
        doctorId="d1"
        date="2026-12-23"
        onDoctor={() => {}}
        onDate={() => {}}
      />,
    );
    expect(screen.getByRole("combobox", { name: "Doctor" })).toBeTruthy();
    expect(screen.getByLabelText("Date")).toBeTruthy();
  });
});
