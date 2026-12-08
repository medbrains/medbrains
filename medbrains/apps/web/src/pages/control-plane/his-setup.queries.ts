/** TanStack Query hooks for integrated HIS branding and clinical setup (CP-2b.2a). */
import { setupApi } from "@medbrains/api/modules/setup";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

const CK = ["control-plane", "his-completeness"] as const;

/** Reads live hospital setup completeness counts (departments, services, locations, users). */
export function useHisCompletenessQuery(enabled: boolean) {
  return useQuery({ queryKey: CK, queryFn: () => setupApi.completenessCheck(), enabled });
}

/** Saves hospital display name and uploaded logo data URL to tenant branding. */
export function useSaveHospitalBrandingMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { displayName: string; logoDataUrl: string | null }) => {
      const name = input.displayName.trim();
      if (name) await setupApi.updateBranding({ key: "display_name", value: name });
      if (input.logoDataUrl) {
        await setupApi.updateBranding({ key: "logo_url", value: input.logoDataUrl });
      }
      return { savedName: Boolean(name), savedLogo: Boolean(input.logoDataUrl) };
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: CK }),
  });
}

/** Seeds standard clinical departments and module masters for the active hospital bricks. */
export function useSeedClinicalSetupMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (moduleCodes: string[]) => {
      const dept = await setupApi.seedDepartmentTemplate();
      const seededModules: string[] = [];
      for (const code of moduleCodes.slice(0, 6)) {
        await setupApi.seedModuleMasters({ module_code: code });
        seededModules.push(code);
      }
      return { departmentsCreated: dept.created, seededModules };
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: CK }),
  });
}
