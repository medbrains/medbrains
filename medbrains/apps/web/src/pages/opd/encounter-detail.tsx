import { nullOn404 } from "@medbrains/api";
// OPD EncounterDetail — split from opd.tsx; each tab's content lives in visit-tab-panels.

import { Box, Menu, Stack } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import {
  useHasAnyPermission,
  useHasPermission,
  useModuleStore,
  useOrderBasketStore,
  usePermissionStore,
} from "@medbrains/stores";
import type {
  Consultation,
  Diagnosis,
  LabTestCatalog,
  PatientAllergy,
  PrescriptionWithItems,
  Vital,
} from "@medbrains/types";
import { P } from "@medbrains/types";
import {
  IconArrowRight,
  IconChevronDown,
  IconClipboardList,
  IconEye,
  IconFileText,
  IconFlask,
  IconRoute,
  IconUser,
} from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useClinicalEmit, VisitSummaryPrint } from "@/components";
import { CampRegistrationModal } from "@/components/Camp/CampRegistrationModal";
import { OrderBasketChip } from "@/components/OrderBasket/OrderBasketChip";
import type { OrderBasketTab } from "@/components/OrderBasket/OrderBasketWorkspace";
import { OrderBasketWorkspace } from "@/components/OrderBasket/OrderBasketWorkspace";
import { PatientContextSummary } from "@/components/Patient/PatientContextSummary";
import { PatientFlowNavigator } from "@/components/Patient/PatientFlowNavigator";
import { PrintDocumentIconMenu } from "@/components/Print/PrintDocumentIconMenu";
import { EncounterPanels } from "@/components/panels/EncounterPanels";
import { usePanels } from "@/components/panels/use-panels";
import { Button, Modal, toast } from "@/components/ui";
import { useHashTabs } from "@/hooks/useHashTabs";
import { mrdService } from "@/services/mrd.service";
import { opdService } from "@/services/opd.service";
import styles from "../opd-encounter.module.scss";
import {
  activeOpdPharmacyOrderIdForJourney,
  activeOpdPharmacyRxQueueIdForJourney,
  deriveOpdJourneyCompletedEvents,
  isOpdEncounterTabValue,
  OPD_ENCOUNTER_TAB_VALUES,
  opdEncounterOrderBasketRoute,
  opdEncounterTabForOrderBasket,
  opdEncounterWorkspaceTabRoute,
  opdOrderBasketTabFromSearchParams,
} from "../opd-workspace";
import { AdmitToIpdButton } from "./admit-to-ipd-button";
import { GroupAppointmentModal } from "./group-appointment-modal";
import { useLabReadGates } from "./lab-read-gates";
import { VisitBar } from "./visit-bar";
import { VisitSummaryStrip } from "./visit-summary-strip";
import { isVisitTabAllowed } from "./visit-tab-panels";
import { visibleVisitTabs, visitTabStatuses } from "./visit-tabs";
import { VisitWorkspace } from "./visit-workspace";

export function EncounterDetail({
  encounterId,
  patientId,
  patientName,
  uhid,
  doctorId,
  departmentId,
  canUpdate,
  status,
  backLabel,
  onBack,
  finishAction,
}: {
  encounterId: string;
  patientId: string;
  patientName: string;
  uhid: string;
  doctorId: string | null;
  departmentId: string;
  canUpdate: boolean;
  /** The visit's status, shown beside the patient. */
  status: string;
  backLabel: string;
  onBack: () => void;
  /** The page's Finish visit control, last in the header. */
  finishAction: ReactNode;
}) {
  // A selector, not the hook: the tab list is filtered per tab, and
  // `useHasAnyPermission` cannot be called once per item.
  const hasAnyPermission = usePermissionStore((state) => state.hasAnyPermission);
  const disabledModules = useModuleStore((state) => state.disabledModules);
  const tabs = useMemo(
    () =>
      visibleVisitTabs({
        isTabAllowed: (value) => isVisitTabAllowed(value, hasAnyPermission),
        disabledModules,
      }),
    [hasAnyPermission, disabledModules],
  );
  const canOrder = useHasPermission(P.ORDER_BASKET.SIGN);
  const canGenerateMrdCaseSheet = useHasPermission(P.MRD.CASE_SHEETS_GENERATE);
  const canViewMrdCaseSheets = useHasPermission(P.MRD.CASE_SHEETS_VIEW);
  // Each read below is gated on the permission its endpoint enforces. The
  // page opens on opd.queue.view, so a front desk reaching it sent six reads
  // the server refused (authorization rule 8: gate the query, not the control).
  const canListVitals = useHasPermission(P.OPD.VITALS_LIST);
  const canReadVisitDiagnoses = useHasAnyPermission([
    P.OPD.DIAGNOSES_LIST,
    P.OPD.DIAGNOSES_CREATE,
    P.OPD.DIAGNOSES_UPDATE,
  ]);
  const { canListLabOrders, canReadLabCatalog } = useLabReadGates();
  const canViewPatient = useHasPermission(P.PATIENTS.VIEW);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const emit = useClinicalEmit();
  const orderBasketDeepLinkTab = opdOrderBasketTabFromSearchParams(searchParams);
  const [summaryOpened, { open: openSummary, close: closeSummary }] = useDisclosure(false);
  // Controlled so the Patient Flow "IPD" chip can open the same Admit modal.
  const admitControl = useDisclosure(false);
  // Brick panels (Billing, Emergency) open from the flow chip of the same brick.
  const encounterPanels = usePanels("opd.encounter");
  const [openPanel, setOpenPanel] = useState<string | null>(null);
  const campControl = useDisclosure(false);
  const [patientPeekOpened, patientPeek] = useDisclosure(false);
  const [journeyOpened, journey] = useDisclosure(false);
  // The basket button shows only while it holds unsigned orders; ordering
  // itself is in the Actions menu and on the Orders tab.
  const basketItems = useOrderBasketStore((s) => s.items.length);
  const [activeEncounterTab, setActiveEncounterTab] = useHashTabs(
    "consultation",
    OPD_ENCOUNTER_TAB_VALUES,
  );
  const activeWorkspaceTab = isOpdEncounterTabValue(activeEncounterTab)
    ? activeEncounterTab
    : "consultation";
  const basketOpened = orderBasketDeepLinkTab !== null;
  const basketTab = orderBasketDeepLinkTab ?? "drug";

  function openOrderBasket(tab: OrderBasketTab = "drug") {
    setActiveEncounterTab(opdEncounterTabForOrderBasket(tab));
    void navigate(opdEncounterOrderBasketRoute(encounterId, tab));
  }

  function changeOrderBasketTab(tab: OrderBasketTab) {
    setActiveEncounterTab(opdEncounterTabForOrderBasket(tab));
    void navigate(opdEncounterOrderBasketRoute(encounterId, tab), { replace: true });
  }

  function closeOrderBasket() {
    void navigate(opdEncounterWorkspaceTabRoute(encounterId, activeWorkspaceTab), {
      replace: true,
    });
  }

  // Fetch all data for visit summary print
  const { data: vitals = [] } = useQuery({
    queryKey: ["vitals", encounterId],
    queryFn: () => opdService.listVitals(encounterId),
    enabled: canListVitals,
  });
  const { data: consultation } = useQuery<Consultation | null>({
    queryKey: ["consultation", encounterId],
    queryFn: () => opdService.getConsultation(encounterId).catch(nullOn404),
  });
  const { data: diagnoses = [] } = useQuery({
    queryKey: ["diagnoses", encounterId],
    queryFn: () => opdService.listDiagnoses(encounterId),
    enabled: canReadVisitDiagnoses,
  });
  const { data: prescriptions = [] } = useQuery<PrescriptionWithItems[]>({
    queryKey: ["prescriptions", encounterId],
    queryFn: () => opdService.listPrescriptions(encounterId),
  });
  const { data: labOrdersResponse } = useQuery({
    queryKey: ["lab-orders", encounterId],
    queryFn: () => opdService.listLabOrders({ encounter_id: encounterId }),
    enabled: canListLabOrders,
  });
  const { data: labCatalog = [] } = useQuery({
    queryKey: ["lab-catalog"],
    queryFn: () => opdService.listLabCatalog(),
    enabled: canReadLabCatalog,
  });
  // hospital_name / address / phone feed the printed summary's
  // letterhead. The tenant-settings read is served under admin.settings.read,
  // which a prescriber need not hold — refused, `hospitalSettings` is empty,
  // getSetting returns undefined for all three, and the prescription prints
  // with no institutional identification on it. Whether that should block
  // printing outright is a product call; this at least stops the fetch from
  // being made by someone the server will refuse.
  const canReadSettings = useHasAnyPermission([
    P.ADMIN.SETTINGS_READ,
    P.ADMIN.SETTINGS_GENERAL_MANAGE,
  ]);
  const { data: hospitalSettings = [] } = useQuery({
    queryKey: ["tenant-settings", "general"],
    queryFn: () => opdService.getTenantSettings("general"),
    enabled: canReadSettings,
    staleTime: 600_000,
  });
  const { data: mrdCaseSheetPackets = [] } = useQuery({
    queryKey: ["mrd-case-sheets", "opd", encounterId],
    queryFn: () =>
      mrdService.listMrdCaseSheetPackets({
        encounter_id: encounterId,
        packet_type: "opd",
      }),
    enabled: canViewMrdCaseSheets,
    staleTime: 60_000,
  });
  const latestMrdCaseSheet = mrdCaseSheetPackets[0];
  const encounterLabOrders = useMemo(() => labOrdersResponse?.orders ?? [], [labOrdersResponse]);
  const journeyCompletedEvents = useMemo(
    () => deriveOpdJourneyCompletedEvents(prescriptions, encounterLabOrders, mrdCaseSheetPackets),
    [encounterLabOrders, mrdCaseSheetPackets, prescriptions],
  );
  const activePharmacyOrderId = activeOpdPharmacyOrderIdForJourney(prescriptions);
  const activePharmacyRxQueueId = activeOpdPharmacyRxQueueIdForJourney(prescriptions);

  const generateMrdCaseSheetMutation = useMutation({
    mutationFn: () => mrdService.generateOpdCaseSheetPacket(encounterId),
    onSuccess: (packet) => {
      emit("mrd.case_sheet.generated", {
        packet_id: packet.id,
        packet_number: packet.packet_number,
        packet_type: packet.packet_type,
        patient_id: packet.patient_id,
        encounter_id: packet.encounter_id,
        source_record_id: packet.id,
      });
      void queryClient.invalidateQueries({ queryKey: ["mrd-case-sheets"] });
      toast.success(`${packet.packet_number} is available in MRD case sheets`, {
        title: "Sent to MRD",
      });
    },
    onError: () => {
      toast.error("Unable to generate the OPD case-sheet packet", {
        title: "MRD handoff failed",
      });
    },
  });

  // Allergy data
  const { data: allergies = [] } = useQuery({
    queryKey: ["patient-allergies", patientId],
    queryFn: () => opdService.listPatientAllergies(patientId),
    enabled: canViewPatient,
  });
  const activeAllergies = (allergies as PatientAllergy[]).filter((a) => a.is_active);

  /** A general hospital setting for the printed summary's letterhead, if this reader may read it. */
  const getSetting = (key: string) => {
    const row = hospitalSettings.find((s) => s.key === key);
    return row ? String(row.value) : undefined;
  };

  /** What a journey stage chip does inside the visit; null lets it open its own page. */
  const journeyStageAction = (stage: string): (() => void) | null => {
    if (stage === "pharmacy" && canOrder) return () => openOrderBasket("drug");
    if (stage === "ipd") return admitControl[1].open;
    if (stage === "patient") return patientPeek.open;
    const panel = encounterPanels.find((p) => p.brick === stage);
    if (panel) return () => setOpenPanel(panel.id);
    if (stage === "camp") return campControl[1].open;
    return null;
  };

  return (
    <Box className={styles.visit}>
      {summaryOpened && (
        <VisitSummaryPrint
          opened={summaryOpened}
          onClose={closeSummary}
          patientName={patientName}
          uhid={uhid}
          visitDate={new Date().toISOString()}
          hospitalName={getSetting("hospital_name")}
          hospitalAddress={getSetting("hospital_address")}
          hospitalPhone={getSetting("hospital_phone")}
          vitals={vitals as Vital[]}
          consultation={consultation as Consultation | null}
          diagnoses={diagnoses as Diagnosis[]}
          prescriptions={prescriptions}
          labOrders={encounterLabOrders}
          labCatalog={labCatalog as LabTestCatalog[]}
        />
      )}

      <VisitBar
        patientId={patientId}
        patientName={patientName}
        uhid={uhid}
        encounterId={encounterId}
        status={status}
        backLabel={backLabel}
        onBack={onBack}
      >
        {canOrder && basketItems > 0 && <OrderBasketChip onClick={() => openOrderBasket("drug")} />}
        <Menu shadow="md" width={240} position="bottom-end" keepMounted>
          <Menu.Target>
            <Button tone="secondary" size="sm" rightSection={<IconChevronDown size={16} />}>
              Actions
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item leftSection={<IconUser size={16} />} onClick={patientPeek.open}>
              Patient record
            </Menu.Item>
            <Menu.Item leftSection={<IconRoute size={16} />} onClick={journey.open}>
              Patient journey
            </Menu.Item>
            {canOrder && (
              <Menu.Item
                leftSection={<IconFlask size={16} />}
                onClick={() => openOrderBasket("lab")}
              >
                Order lab tests
              </Menu.Item>
            )}
            {canOrder && (
              <Menu.Item
                leftSection={<IconEye size={16} />}
                onClick={() => openOrderBasket("radiology")}
              >
                Order imaging
              </Menu.Item>
            )}
            <AdmitToIpdButton
              encounterId={encounterId}
              patientName={patientName}
              asMenuItem
              control={admitControl}
            />
            <GroupAppointmentModal patientId={patientId} asMenuItem />
            {canGenerateMrdCaseSheet && (
              <Menu.Item
                leftSection={<IconClipboardList size={16} />}
                onClick={() => generateMrdCaseSheetMutation.mutate()}
                disabled={generateMrdCaseSheetMutation.isPending}
              >
                {latestMrdCaseSheet ? "Update MRD" : "Send to MRD"}
              </Menu.Item>
            )}
            {canViewMrdCaseSheets && latestMrdCaseSheet && (
              <Menu.Item
                leftSection={<IconArrowRight size={16} />}
                onClick={() =>
                  navigate(`/mrd?packet_type=opd&encounter_id=${encounterId}#case-sheets`)
                }
              >
                MRD packet
              </Menu.Item>
            )}
          </Menu.Dropdown>
        </Menu>
        <PrintDocumentIconMenu
          idKind="encounter"
          recordId={encounterId}
          recordLabel="visit documents"
          label="Print"
          extraItems={
            <Menu.Item leftSection={<IconFileText size={16} />} onClick={openSummary}>
              Visit summary
            </Menu.Item>
          }
        />
        {finishAction}
      </VisitBar>
      <VisitSummaryStrip encounterId={encounterId} patientId={patientId} />
      <Modal opened={journeyOpened} onClose={journey.close} title="Patient journey" size="xl">
        <PatientFlowNavigator
          patientId={patientId}
          active="opd"
          activeEncounterId={encounterId}
          activePharmacyOrderId={activePharmacyOrderId}
          activePharmacyRxQueueId={activePharmacyRxQueueId}
          completedEvents={journeyCompletedEvents}
          onStageAction={(stage) => {
            // A stage this visit can act on opens in place, after the journey closes.
            const act = journeyStageAction(stage);
            if (act) {
              journey.close();
              act();
            }
            return act !== null;
          }}
        />
      </Modal>
      <EncounterPanels
        panels={encounterPanels}
        openPanel={openPanel}
        patientId={patientId}
        encounterId={encounterId}
        onClose={() => setOpenPanel(null)}
      />
      <CampRegistrationModal
        patientId={patientId}
        patientName={patientName}
        control={campControl}
      />
      <Modal opened={patientPeekOpened} onClose={patientPeek.close} title="Patient" size="lg">
        <Stack gap="sm">
          <PatientContextSummary patientId={patientId} />
          <Button
            tone="primary"
            size="sm"
            onClick={() => {
              patientPeek.close();
              void navigate(`/patients/${patientId}`);
            }}
          >
            Open full patient record
          </Button>
        </Stack>
      </Modal>

      <VisitWorkspace
        statuses={visitTabStatuses({
          diagnoses: diagnoses.length,
          drugs: prescriptions.reduce((n, rx) => n + rx.items.length, 0),
          orders: encounterLabOrders.length,
        })}
        activeTab={activeEncounterTab}
        onTabChange={setActiveEncounterTab}
        primary={tabs.primary}
        more={tabs.more}
        context={{
          encounterId,
          patientId,
          patientName,
          uhid,
          doctorId,
          departmentId,
          canUpdate,
          allergies: activeAllergies.map((a) => a.allergen_name),
        }}
      />
      <OrderBasketWorkspace
        opened={basketOpened}
        onClose={closeOrderBasket}
        encounterId={encounterId}
        patientId={patientId}
        activeTab={basketTab}
        onActiveTabChange={changeOrderBasketTab}
        onSigned={() => {
          void queryClient.invalidateQueries({ queryKey: ["lab-orders", encounterId] });
          void queryClient.invalidateQueries({ queryKey: ["prescriptions", encounterId] });
          void queryClient.invalidateQueries({ queryKey: ["opd-pharmacy-dispatch", encounterId] });
          void queryClient.invalidateQueries({ queryKey: ["patient-invoices", patientId] });
          void queryClient.invalidateQueries({ queryKey: ["patient-dicom-studies", patientId] });
        }}
      />
    </Box>
  );
}
