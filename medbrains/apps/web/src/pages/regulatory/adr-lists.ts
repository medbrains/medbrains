import { useHasPermission } from "@medbrains/stores";
import { type AdrReport, type MateriovigilanceReport, P } from "@medbrains/types";
import { useQuery } from "@tanstack/react-query";
import { regulatoryService } from "@/services/regulatory.service";

/**
 * The ADR tab's two lists, each read only by a role its route serves
 * (`regulatory.adr.list`, `regulatory.materiovigilance.list`): the tab shows
 * for either code, so one of the reads would otherwise come back 403.
 */
export function useAdrLists(statusFilter: string | null) {
  const canListAdr = useHasPermission(P.REGULATORY.ADR_LIST);
  const canListMv = useHasPermission(P.REGULATORY.MATERIOVIGILANCE_LIST);
  const params = statusFilter ? { status: statusFilter } : undefined;
  const adr = useQuery<AdrReport[]>({
    queryKey: ["regulatory-adr", statusFilter],
    queryFn: () => regulatoryService.listAdrReports(params),
    enabled: canListAdr,
  });
  const mv = useQuery<MateriovigilanceReport[]>({
    queryKey: ["regulatory-mv", statusFilter],
    queryFn: () => regulatoryService.listMvReports(params),
    enabled: canListMv,
  });
  return { canListAdr, canListMv, adr, mv };
}
