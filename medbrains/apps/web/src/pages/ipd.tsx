import { Card, Stack, Tabs } from "@mantine/core";
import { useHasPermission } from "@medbrains/stores";
import { P } from "@medbrains/types";
import {
  IconAlertTriangle,
  IconBed,
  IconBuildingHospital,
  IconCalendarTime,
  IconChartBar,
  IconLayoutGrid,
} from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { ClinicalEventProvider, PageHeader } from "@/components";
import { PatientContextBanner } from "@/components/Patient/PatientContextBanner";
import { Alert, Button, OverflowTabBar } from "@/components/ui";
import { useHashTabs } from "@/hooks/useHashTabs";
import { useRequirePermission } from "@/hooks/useRequirePermission";
import { AdmissionPacketModal, type AdmissionPacketTarget } from "./ipd/AdmissionPacketModal";
import { AdmissionDetail } from "./ipd/admission-detail";
import { AdmissionForm } from "./ipd/admission-form";
import { AdmissionsTab } from "./ipd/admissions";
import { BedDashboardTab } from "./ipd/bed-dashboard";
import { ExpectedDischargesTab } from "./ipd/expected-discharges";
import { IpdWardCommandStrip } from "./ipd/IpdWardCommandStrip";
import { ReportsTab } from "./ipd/reports-tab";
import { WardsTab } from "./ipd/wards";

const IPD_LANDING_DEFAULT_TAB = "admissions";

export function IpdPage() {
  useRequirePermission(P.IPD.ADMISSIONS_LIST);

  return (
    <ClinicalEventProvider moduleCode="ipd" contextCode="ipd-admissions">
      <IpdPageInner />
    </ClinicalEventProvider>
  );
}

function IpdPageInner() {
  const { t } = useTranslation("ipd");
  const canViewBedDashboard = useHasPermission(P.IPD.BED_DASHBOARD_VIEW);
  const canManageWards = useHasPermission(P.IPD.WARDS_MANAGE);
  const canViewReports = useHasPermission(P.IPD.REPORTS_VIEW);
  const canViewWards = canManageWards || canViewBedDashboard;
  const defaultLandingTab = canViewBedDashboard ? "bed-dashboard" : IPD_LANDING_DEFAULT_TAB;
  const landingTabValues = useMemo(
    () => [
      ...(canViewBedDashboard ? ["bed-dashboard"] : []),
      IPD_LANDING_DEFAULT_TAB,
      ...(canViewWards ? ["wards"] : []),
      ...(canViewReports ? ["reports"] : []),
      "expected-discharges",
    ],
    [canViewBedDashboard, canViewReports, canViewWards],
  );
  const [activeLandingTab, setActiveLandingTab] = useHashTabs(defaultLandingTab, landingTabValues);
  const safeActiveLandingTab = landingTabValues.includes(activeLandingTab)
    ? activeLandingTab
    : defaultLandingTab;

  return (
    <div>
      <PageHeader
        title={t("title.ipd")}
        subtitle={t("subtitle.inpatientDepartment")}
        icon={<IconBed size={20} stroke={1.5} />}
        color="primary"
      />
      <IpdWardCommandStrip />

      <Tabs value={safeActiveLandingTab} onChange={setActiveLandingTab} keepMounted={false}>
        <OverflowTabBar
          mb="md"
          activeTab={safeActiveLandingTab}
          onSelectTab={setActiveLandingTab}
          items={[
            ...(canViewBedDashboard
              ? [
                  {
                    value: "bed-dashboard",
                    label: "Ward Census & Beds",
                    icon: <IconLayoutGrid size={16} />,
                  },
                ]
              : []),
            { value: "admissions", label: t("admissions"), icon: <IconBed size={16} /> },
            ...(canViewWards
              ? [{ value: "wards", label: t("wards"), icon: <IconBuildingHospital size={16} /> }]
              : []),
            ...(canViewReports
              ? [{ value: "reports", label: t("reports"), icon: <IconChartBar size={16} /> }]
              : []),
            {
              value: "expected-discharges",
              label: t("expectedDischarges"),
              icon: <IconCalendarTime size={16} />,
            },
          ]}
        />

        <Tabs.Panel value="admissions">
          <AdmissionsTab />
        </Tabs.Panel>
        {canViewWards && (
          <Tabs.Panel value="wards">
            <WardsTab />
          </Tabs.Panel>
        )}
        {canViewBedDashboard && (
          <Tabs.Panel value="bed-dashboard">
            <BedDashboardTab />
          </Tabs.Panel>
        )}
        {canViewReports && (
          <Tabs.Panel value="reports">
            <ReportsTab />
          </Tabs.Panel>
        )}
        <Tabs.Panel value="expected-discharges">
          <ExpectedDischargesTab />
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════
// ── Admissions Tab ───────────────────────────────────────
// ═══════════════════════════════════════════════════════════

/** Dedicated IPD New Admission page honoring pre-selected patient, department, ward, and bed query params. */
export function IpdNewAdmissionPage() {
  useRequirePermission(P.IPD.ADMISSIONS_CREATE);

  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [createdPacket, setCreatedPacket] = useState<AdmissionPacketTarget | null>(null);
  const initialPatientId = searchParams.get("patient_id") ?? "";
  const initialDepartmentId = searchParams.get("department_id") ?? "";
  const initialWardId = searchParams.get("ward_id") ?? "";
  const initialBedId = searchParams.get("bed_id") ?? "";

  /** Closes the post-admit packet modal and opens the newly created inpatient chart. */
  const handlePacketClose = () => {
    const admissionId = createdPacket?.admissionId;
    setCreatedPacket(null);
    if (admissionId) void navigate(`/ipd/admissions/${admissionId}`);
  };

  return (
    <ClinicalEventProvider moduleCode="ipd" contextCode="ipd-new-admission">
      <Stack>
        <PageHeader
          title="New IPD admission"
          subtitle="Admit a registered patient into an interconnected department, ward, bed, and care team."
          icon={<IconBed size={20} stroke={1.5} />}
          color="primary"
          actions={
            <Button tone="ghost" onClick={() => navigate("/ipd")}>
              Back to IPD
            </Button>
          }
        />
        {initialPatientId && (
          <PatientContextBanner patientId={initialPatientId} collectLane="ipd" />
        )}
        <Card withBorder p="md">
          <AdmissionForm
            key={`${initialPatientId}-${initialDepartmentId}-${initialWardId}-${initialBedId}`}
            initialPatientId={initialPatientId}
            initialDepartmentId={initialDepartmentId}
            initialWardId={initialWardId}
            initialBedId={initialBedId}
            onCancel={() => navigate("/ipd")}
            onCreated={(result) =>
              setCreatedPacket({
                admissionId: result.admission.id,
                admissionNumber: result.admission.admission_number,
                patientId: result.admission.patient_id,
              })
            }
          />
        </Card>
        <AdmissionPacketModal target={createdPacket} onClose={handlePacketClose} />
      </Stack>
    </ClinicalEventProvider>
  );
}

export function IpdAdmissionDetailPage() {
  useRequirePermission(P.IPD.ADMISSIONS_VIEW);

  const navigate = useNavigate();
  const { admissionId } = useParams<{ admissionId: string }>();
  const canCreate = useHasPermission(P.IPD.ADMISSIONS_CREATE);
  const canManageBeds = useHasPermission(P.IPD.BEDS_MANAGE);
  const canDischarge = useHasPermission(P.IPD.DISCHARGE_CREATE);

  if (!admissionId) {
    return (
      <ClinicalEventProvider moduleCode="ipd" contextCode="ipd-admission-detail">
        <Stack>
          <PageHeader
            title="IPD admission"
            subtitle="Admission route is missing an admission identifier."
            icon={<IconBed size={20} stroke={1.5} />}
            color="primary"
            actions={
              <Button tone="ghost" onClick={() => navigate("/ipd")}>
                Back to IPD
              </Button>
            }
          />
          <Alert tone="danger" icon={<IconAlertTriangle size={16} />}>
            Unable to open this IPD admission because the route does not include an admission ID.
          </Alert>
        </Stack>
      </ClinicalEventProvider>
    );
  }

  return (
    <ClinicalEventProvider moduleCode="ipd" contextCode="ipd-admission-detail">
      <Stack>
        <PageHeader
          title="IPD admission"
          subtitle="Patient, orders, nursing, discharge, billing, and documentation workspace."
          icon={<IconBed size={20} stroke={1.5} />}
          color="primary"
          actions={
            <Button tone="ghost" onClick={() => navigate("/ipd")}>
              Back to IPD
            </Button>
          }
        />
        <AdmissionDetail
          admissionId={admissionId}
          canCreate={canCreate}
          canManageBeds={canManageBeds}
          canDischarge={canDischarge}
        />
      </Stack>
    </ClinicalEventProvider>
  );
}

// ═══════════════════════════════════════════════════════════
// ── Admission Detail ─────────────────────────────────────
// ═══════════════════════════════════════════════════════════
