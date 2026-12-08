/** TanStack Query hooks for integrated HIS branding and clinical setup (CP-2b.2a). */
import { setupApi } from "@medbrains/api/modules/setup";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

const CK = ["control-plane", "his-completeness"] as const;

/** Reads live hospital setup completeness counts (departments, services, locations, users). */
export function useHisCompletenessQuery(enabled: boolean) {
  return useQuery({ queryKey: CK, queryFn: () => setupApi.completenessCheck(), enabled });
}

/** Saves hospital display name and uploaded logo data URL with partial-failure reporting. */
export function useSaveHospitalBrandingMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { displayName: string; logoDataUrl: string | null }) => {
      const name = input.displayName.trim();
      let savedName = false;
      if (name) {
        await setupApi.updateBranding({ key: "display_name", value: name });
        savedName = true;
      }
      if (input.logoDataUrl) {
        try {
          await setupApi.updateBranding({ key: "logo_url", value: input.logoDataUrl });
        } catch (err) {
          const msg = err instanceof Error ? err.message : "upload failed";
          throw new Error(savedName ? `Name saved, but logo failed: ${msg}` : msg);
        }
      }
      return { savedName, savedLogo: Boolean(input.logoDataUrl) };
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: CK });
      void qc.invalidateQueries({ queryKey: ["branding"] });
    },
  });
}

/** Seeds standard clinical departments and selected module masters with partial-failure reporting. */
export function useSeedClinicalSetupMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (moduleCodes: string[]) => {
      const dept = await setupApi.seedDepartmentTemplate();
      const seededModules: string[] = [];
      for (const code of moduleCodes.slice(0, 6)) {
        try {
          await setupApi.seedModuleMasters({ module_code: code });
          seededModules.push(code);
        } catch (err) {
          const msg = err instanceof Error ? err.message : "seed failed";
          throw new Error(
            `Created ${dept.created} dept(s); seeded [${seededModules.join(", ")}], failed on ${code}: ${msg}`,
          );
        }
      }
      return { departmentsCreated: dept.created, seededModules };
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: CK }),
  });
}

/** Fetches active hospital roles when the caller can list roles (`admin.roles.list`). */
export function useHisRolesQuery(enabled: boolean) {
  return useQuery({
    queryKey: ["control-plane", "his-roles"],
    queryFn: () => setupApi.listRoles(),
    enabled,
    staleTime: 60_000,
  });
}

/** Creates a single HIS staff account via `/setup/users` and refreshes completeness counts. */
export function useCreateStaffUserMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: {
      full_name: string;
      username: string;
      email: string;
      password: string;
      role: string;
    }) => setupApi.createSetupUser(data),
    onSettled: () => void qc.invalidateQueries({ queryKey: CK }),
  });
}
