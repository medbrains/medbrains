import { usePermissionStore } from "@medbrains/stores";
import type { MpiMatchResult } from "@medbrains/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/test-utils";
import { DuplicateMatchTable } from "./DuplicateMatchTable";

const match = (over: Partial<MpiMatchResult>): MpiMatchResult => ({
  id: "p1",
  uhid: "UH-1",
  first_name: "Lakshmi",
  last_name: "",
  date_of_birth: "1984-03-12",
  phone: "9840012345",
  gender: "female",
  score: 0.99,
  pharmacy_customer: false,
  ...over,
});

describe("DuplicateMatchTable", () => {
  afterEach(() => usePermissionStore.getState().setPermissions("clerk", []));

  it("tells two Lakshmi Devi on one phone apart by age, sex and date of birth", () => {
    const year = new Date().getFullYear();
    render(
      <DuplicateMatchTable
        matches={[
          match({
            last_name: "Devi",
            date_of_birth: `${year - 58}-01-02`,
            reasons: ["Same phone"],
          }),
          match({ id: "p2", uhid: "UH-2", last_name: "Devi", date_of_birth: `${year - 34}-01-02` }),
        ]}
        onOpen={vi.fn()}
        onCompleted={vi.fn()}
      />,
    );
    expect(screen.getByText("58y · F")).toBeInTheDocument();
    expect(screen.getByText("34y · F")).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`${year - 58}`))).toBeInTheDocument();
    expect(screen.getByText("Same phone")).toBeInTheDocument();
  });

  it("drops age and date of birth, keeping sex, where the date of birth is masked", () => {
    usePermissionStore.getState().setPermissions("clerk", [], { "patients.date_of_birth": "mask" });
    render(<DuplicateMatchTable matches={[match({})]} onOpen={vi.fn()} onCompleted={vi.fn()} />);
    expect(screen.getByText("F")).toBeInTheDocument();
    expect(screen.queryByText(/1984/)).not.toBeInTheDocument();
  });

  it("says how sure the check is and why, not a bare percentage", () => {
    render(
      <DuplicateMatchTable
        matches={[
          match({
            band: "likely",
            reasons: ["Name matches in another spelling", "Date of birth matches"],
          }),
          match({ id: "p2", first_name: "Shyam", band: "review", reasons: ["Name differs"] }),
        ]}
        onOpen={vi.fn()}
        onCompleted={vi.fn()}
      />,
    );
    // No i18n backend in tests: the keys stand for "Likely same" and
    // "Check".
    expect(screen.getByText("match.band.likely")).toBeInTheDocument();
    expect(screen.getByText("match.band.review")).toBeInTheDocument();
    expect(screen.getByText("Name matches in another spelling")).toBeInTheDocument();
    expect(screen.queryByText("99%")).not.toBeInTheDocument();
  });
});
