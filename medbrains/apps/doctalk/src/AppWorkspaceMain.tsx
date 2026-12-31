/**
 * Main workspace switcher inside DocTalk Mini-HIMS AppShell.Main.
 */
import { Alert, Anchor, AppShell, Button, Card, Group, Text } from "@mantine/core";
import { Suspense } from "react";
import {
  BillingScreen,
  CallbacksScreen,
  CatalogScreen,
  DoctorGrowthScreen,
  EmrScreen,
  IpdScreen,
  LabsScreen,
  PatientsScreen,
  PharmacyScreen,
  QueueScreen,
  SettingsScreen,
  type TabKey,
} from "./appViews";
import type { PrintPayload } from "./components/PrintableSheet";
import type { BillEntry } from "./store/clinicTypes";

export interface AppWorkspaceMainProps {
  activeTab: TabKey;
  setActiveTab: (tab: TabKey) => void;
  selectedVisitId: string;
  setSelectedVisitId: (id: string) => void;
  openVideoOnEmr: boolean;
  setOpenVideoOnEmr: (v: boolean) => void;
  isCloudVerified: boolean;
  sessionState: "checking" | "verified" | "expired" | "offline";
  hasLiveServer: boolean;
  signedInUser: string;
  bills: BillEntry[];
  screenFallback: React.ReactNode;
  onOpenSignIn: () => void;
  onManualSync: () => void;
  onSignOut: () => void;
  onOpenProfile: () => void;
  onOpenTv: () => void;
  onPreviewPublicPage: () => void;
  onOpenFindDirectory: () => void;
  onPrint: (payload: PrintPayload) => void;
}

/** Renders the active clinical or operational workspace tab inside AppShell.Main. */
export function AppWorkspaceMain({
  activeTab,
  setActiveTab,
  selectedVisitId,
  setSelectedVisitId,
  openVideoOnEmr,
  setOpenVideoOnEmr,
  isCloudVerified,
  sessionState,
  hasLiveServer,
  signedInUser,
  bills,
  screenFallback,
  onOpenSignIn,
  onManualSync,
  onSignOut,
  onOpenProfile,
  onOpenTv,
  onPreviewPublicPage,
  onOpenFindDirectory,
  onPrint,
}: AppWorkspaceMainProps) {
  return (
    <AppShell.Main>
      <Suspense fallback={screenFallback}>
        {sessionState === "expired" && hasLiveServer && (
          <Alert color="orange" mb="md" title="Cloud session expired">
            <Group justify="space-between" wrap="wrap" gap="xs">
              <Text size="xs">
                Sign in again to resume Google Meet provisioning and AWS Voice transcription.
              </Text>
              <Button size="xs" color="orange" onClick={onOpenSignIn}>
                Sign In Again
              </Button>
            </Group>
          </Alert>
        )}
        {activeTab === "queue" && (
          <QueueScreen
            isCloudActive={isCloudVerified}
            onRequireAuth={onOpenSignIn}
            onOpenEmr={(id, video) => {
              setSelectedVisitId(id);
              setOpenVideoOnEmr(Boolean(video));
              setActiveTab("emr");
            }}
          />
        )}
        {activeTab === "emr" && (
          <EmrScreen
            selectedVisitId={selectedVisitId}
            initialOpenVideo={openVideoOnEmr}
            isCloudActive={isCloudVerified}
            onRequireAuth={onOpenSignIn}
            onSelectVisit={setSelectedVisitId}
            onNavigateTab={(tab) => setActiveTab(tab)}
            onPrintCaseSheet={(sheet) => onPrint({ kind: "casesheet", data: sheet })}
            onPrintDocument={(title, body) => onPrint({ kind: "document", title, body })}
          />
        )}
        {activeTab === "pharmacy" && (
          <PharmacyScreen onPrintRx={(rx) => onPrint({ kind: "rx", data: rx })} />
        )}
        {activeTab === "labs" && <LabsScreen />}
        {activeTab === "ipd" && (
          <IpdScreen onPrintDischarge={(bed) => onPrint({ kind: "discharge", data: bed })} />
        )}
        {activeTab === "callbacks" && (
          <CallbacksScreen onBookedVisit={() => setActiveTab("queue")} />
        )}
        {activeTab === "catalog" && <CatalogScreen />}
        {activeTab === "patients" && <PatientsScreen />}
        {activeTab === "billing" && (
          <BillingScreen
            onOpenSettings={() => setActiveTab("settings")}
            onPrintBill={(bill) => onPrint({ kind: "receipt", data: bill })}
            onPrintDayClose={() => onPrint({ kind: "dayclose", bills })}
          />
        )}
        {activeTab === "settings" && (
          <SettingsScreen
            isCloudActive={isCloudVerified}
            sessionState={sessionState}
            signedInUser={signedInUser}
            onRequireAuth={onOpenSignIn}
            onManualSync={onManualSync}
            onSignOut={onSignOut}
            onOpenTokenTv={onOpenTv}
            onJumpToCatalog={() => setActiveTab("catalog")}
          />
        )}
        {activeTab === "growth" && (
          <DoctorGrowthScreen
            isCloudActive={isCloudVerified}
            onRequireAuth={onOpenSignIn}
            onEditProfile={onOpenProfile}
            onPreviewPublicPage={onPreviewPublicPage}
            onOpenFindDirectory={onOpenFindDirectory}
            onPrintQrStandee={(publicUrl, bookingUrl, variant) =>
              onPrint({ kind: "qr_standee", publicUrl, bookingUrl, variant })
            }
          />
        )}
        <Card withBorder mt="xl" padding="sm">
          <Group justify="space-between" wrap="wrap" gap="xs">
            <Text size="xs" c="dimmed">
              DocTalk (docta.lk) · Part of MedBrains Hospital OS
            </Text>
            <Anchor
              href="https://www.medbrains.in?utm_source=doctalk&utm_medium=app&utm_campaign=footer"
              target="_blank"
              rel="noopener noreferrer"
              size="xs"
            >
              medbrains.in
            </Anchor>
          </Group>
        </Card>
      </Suspense>
    </AppShell.Main>
  );
}
