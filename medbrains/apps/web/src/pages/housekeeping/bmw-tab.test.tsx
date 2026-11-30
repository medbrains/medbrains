import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/test-utils";

vi.mock("@/services/housekeeping.service", () => ({
  housekeepingService: {
    listBiowasteRecords: vi.fn().mockResolvedValue([]),
    createBiowasteRecord: vi.fn(),
    createSharpReplacement: vi.fn(),
    // Shaped exactly as GET /housekeeping/bmw/schedule rows (after the service unwraps it).
    getBmwSchedule: vi.fn().mockResolvedValue([
      {
        waste_category: "yellow",
        department_id: "d1",
        department_name: "Ward 3",
        total_records: 4,
        last_collection: "2026-11-29",
        total_kg: 12.5,
        total_containers: 2,
      },
    ]),
  },
}));

import { BmwTab } from "./bmw-tab";

describe("BMW tab schedule", () => {
  it("shows a server-shaped schedule row instead of crashing (Sentry MEDBRAINS-8)", async () => {
    render(<BmwTab canCreate={false} />);
    expect(await screen.findByText("Ward 3")).toBeInTheDocument();
    expect(screen.getByText("12.50")).toBeInTheDocument();
    expect(screen.getByText("4")).toBeInTheDocument();
  });
});
