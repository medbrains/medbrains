import { Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { appointmentsService } from "@/services/appointments.service";
import { render, screen, userEvent, waitFor } from "@/test/test-utils";
import { PublicBookingPage } from "./public-booking";

vi.mock("@/services/appointments.service", () => ({
  appointmentsService: {
    getPublicBookableDoctors: vi.fn(),
    getPublicAppointmentSlots: vi.fn(),
    bookPublicAppointment: vi.fn(),
    requestPublicBookingOtp: vi.fn(),
  },
}));

/** Renders PublicBookingPage mounted at `/book/demo-clinic`. */
function renderPublicBooking() {
  return render(
    <Routes>
      <Route path="/book/:tenantCode" element={<PublicBookingPage />} />
    </Routes>,
    { initialEntries: ["/book/demo-clinic"] },
  );
}

describe("PublicBookingPage EasyBook integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(appointmentsService.getPublicBookableDoctors).mockResolvedValue({
      otp_required: false,
      doctors: [
        {
          doctor_id: "doc-diab",
          doctor_name: "Dr. Kavya Rao",
          department_id: "dep-diab",
          department_name: "Endocrinology & Diabetology",
        },
        {
          doctor_id: "doc-ortho",
          doctor_name: "Dr. Arjun Menon",
          department_id: "dep-ortho",
          department_name: "Orthopedics",
        },
      ],
    });
    vi.mocked(appointmentsService.getPublicAppointmentSlots).mockResolvedValue([
      {
        start_time: "09:30",
        end_time: "09:45",
        is_available: true,
        booked_count: 0,
        max_patients: 4,
      },
      {
        start_time: "18:00",
        end_time: "18:15",
        is_available: true,
        booked_count: 0,
        max_patients: 4,
      },
    ]);
    vi.mocked(appointmentsService.bookPublicAppointment).mockResolvedValue({
      appointment_id: "apt-42",
      appointment_date: "2026-12-28",
      slot_start: "09:30",
      slot_end: "09:45",
      doctor_name: "Dr. Kavya Rao",
      department_name: "Endocrinology & Diabetology",
      qr_code_data: "MB-APT-42",
    });
  });

  it("applies AI department hint, filters slots by period, and submits structured EasyBook reason", async () => {
    const user = userEvent.setup();
    renderPublicBooking();

    const aiInput = await screen.findByLabelText(/AI Health & Specialty Navigator/i);
    await user.type(aiInput, "diabetes HbA1c review");
    await user.click(
      screen.getByRole("button", {
        name: /Use Endocrinology & Diabetology & Telehealth Video/i,
      }),
    );

    await waitFor(() => {
      expect(appointmentsService.getPublicAppointmentSlots).toHaveBeenCalledWith(
        expect.objectContaining({ tenant_code: "demo-clinic", doctor_id: "doc-diab" }),
      );
    });

    await user.click(screen.getByRole("radio", { name: "Morning" }));
    expect(await screen.findByRole("button", { name: /9:30/i })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /6:00/i })).toBeNull();

    const dateInput = screen.getByLabelText("Date");
    await user.clear(dateInput);
    await user.type(dateInput, "2026-12-28");

    await user.click(await screen.findByRole("button", { name: /9:30/i }));
    await user.type(screen.getByLabelText("Patient's full name"), "Ananya Iyer");
    await user.type(screen.getByLabelText("Mobile number"), "9876543210");
    await user.type(screen.getByLabelText(/Reason for the visit/i), "Quarterly HbA1c review");
    await user.click(screen.getByRole("button", { name: /Book .* with Dr. Kavya Rao/i }));

    expect(await screen.findByText("You are booked")).toBeTruthy();
    expect(appointmentsService.bookPublicAppointment).toHaveBeenCalledWith(
      expect.objectContaining({
        doctor_id: "doc-diab",
        appointment_date: "2026-12-28",
        slot_start: "09:30",
        reason: expect.stringContaining("Telehealth Video Consult"),
      }),
    );
  });
});
