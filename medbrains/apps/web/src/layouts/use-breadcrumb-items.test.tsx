import { usePermissionStore } from "@medbrains/stores";
import type { Patient } from "@medbrains/types";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { useBreadcrumbItems } from "./use-breadcrumb-items";

const LAKSHMI: Partial<Patient> = {
  id: "p-1",
  first_name: "Lakshmi",
  last_name: "Devi",
  uhid: "UH-0001",
};

/** Renders the trail with the page's patient record already in the cache (or not). */
function trailFor(pathname: string, patient?: Partial<Patient>) {
  const client = new QueryClient();
  if (patient) client.setQueryData(["patient", patient.id], patient);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useBreadcrumbItems(pathname), { wrapper }).result.current;
}

describe("useBreadcrumbItems", () => {
  afterEach(() => usePermissionStore.getState().clearPermissions());

  it("names the patient and UHID instead of the route id", () => {
    usePermissionStore.getState().setPermissions("doctor", [], {});
    expect(trailFor("/patients/p-1", LAKSHMI)[1]).toEqual({
      title: "Lakshmi Devi · UH-0001",
      href: "/patients/p-1",
    });
  });

  it("withholds a masked name and masks the UHID, as the page does", () => {
    usePermissionStore.getState().setPermissions("receptionist", [], {
      "patients.last_name": "mask",
      "patients.uhid": "mask",
    });
    const title = trailFor("/patients/p-1", LAKSHMI)[1]?.title ?? "";
    expect(title.startsWith("Masked name · ")).toBe(true);
    expect(title).not.toMatch(/Lakshmi|Devi|UH-0001/);
    expect(title.endsWith("0001")).toBe(true);
  });

  it("leaves out a hidden UHID", () => {
    usePermissionStore.getState().setPermissions("receptionist", [], {
      "patients.uhid": "hidden",
    });
    expect(trailFor("/patients/p-1", LAKSHMI)[1]?.title).toBe("Lakshmi Devi");
  });

  it("never shows a UUID fragment before the record has loaded", () => {
    const trail = trailFor("/patients/0b9e3c1a-2f4d-4c6b-9a1e-7d5f3b2c1a00");
    expect(trail[1]?.title).toBe("Patient");
  });

  it("names other record ids by what they are", () => {
    const id = "0b9e3c1a-2f4d-4c6b-9a1e-7d5f3b2c1a00";
    expect(trailFor(`/encounters/${id}`)[1]?.title).toBe("OPD Visit");
    expect(trailFor(`/queue/${id}/vitals`)[1]?.title).toBe("Queue Token");
    expect(trailFor(`/queue/${id}`)[1]?.title).toBe("Queue");
    expect(trailFor(`/camp/${id}`)[1]?.title).toBe("Camp");
    expect(trailFor(`/orders/${id}`)[1]?.title).toBe("Record");
    expect(trailFor("/some-page")[0]?.title).toBe("Some Page");
  });
});
