/**
 * DocTalk Mini-HIMS root application shell powered by Mantine 9 + @medbrains/design-system.
 */
import {
  Anchor,
  AppShell,
  Box,
  Center,
  Group,
  Loader,
  Text,
  useMantineColorScheme,
} from "@mantine/core";
import { useDisclosure, useHotkeys } from "@mantine/hooks";
import {
  IconBed,
  IconCashRegister,
  IconFlask,
  IconListDetails,
  IconPhoneCall,
  IconPill,
  IconSettings,
  IconSpeakerphone,
  IconStethoscope,
  IconUsers,
  IconVideo,
} from "@tabler/icons-react";
import { Suspense, useEffect, useState } from "react";
import { AppHeader, AppSidebar, type NavItemConfig } from "./AppHeaderNav";
import { AppWorkspaceMain } from "./AppWorkspaceMain";
import {
  type AppView,
  AuthModal,
  DoctorProfileModal,
  detectInitialView,
  FeatureRequestModal,
  FindDoctorsPage,
  LandingPage,
  MeetAddonPanel,
  PatientCallPage,
  PublicDoctorPage,
  QuickCommandModal,
  type TabKey,
  TokenTvModal,
} from "./appViews";
import { PrintableSheet, type PrintPayload } from "./components/PrintableSheet";
import { applyRouteSeo } from "./services/seo.service";
import { useClinicStore } from "./store/clinicStore";
import { useAppCloudSession } from "./useAppCloudSession";

/** Main DocTalk Mini-HIMS application shell with doctor profile, growth hub, and cloud sync. */
export function App() {
  const clinic = useClinicStore((s) => s.clinic);
  const visits = useClinicStore((s) => s.visits);
  const pharmacy = useClinicStore((s) => s.pharmacy);
  const labs = useClinicStore((s) => s.labs);
  const callbacks = useClinicStore((s) => s.callbacks);
  const bills = useClinicStore((s) => s.bills);
  const clearDemoData = useClinicStore((s) => s.clearDemoData);
  const { colorScheme, toggleColorScheme } = useMantineColorScheme();

  const [view, setView] = useState<AppView>(detectInitialView);
  useEffect(() => {
    applyRouteSeo(view);
  }, [view]);
  const [activeTab, setActiveTab] = useState<TabKey>("queue");
  const [selectedVisitId, setSelectedVisitId] = useState<string>(visits[0]?.id ?? "");
  const [openVideoOnEmr, setOpenVideoOnEmr] = useState(false);
  const [navOpened, { toggle: toggleNav, close: closeNav }] = useDisclosure(false);
  const [authOpened, { open: openAuth, close: closeAuth }] = useDisclosure(false);
  const [profileOpened, { open: openProfile, close: closeProfile }] = useDisclosure(false);
  const [authTab, setAuthTab] = useState<"signup" | "login">("login");
  const [featOpened, { open: openFeat, close: closeFeat }] = useDisclosure(false);
  const [tvOpened, { open: openTv, close: closeTv }] = useDisclosure(false);
  const [cmdOpened, { open: openCmd, close: closeCmd }] = useDisclosure(false);
  const [printPayload, setPrintPayload] = useState<PrintPayload>(null);

  useHotkeys([["mod+K", () => openCmd()]]);

  /** Opens the Sign In or Sign Up modal directly from any screen or banner. */
  function openSignInModal(tab: "login" | "signup" = "login") {
    setAuthTab(tab);
    openAuth();
  }

  const {
    syncing,
    sessionState,
    setSessionState,
    signedInUser,
    isCloudVerified,
    handleManualSync,
    handleSignOut,
  } = useAppCloudSession({
    liveConnectedServer: clinic.liveConnectedServer ?? "",
    server: clinic.server ?? "",
    onRequireSignIn: () => openSignInModal("login"),
    onSignedOut: () => setSelectedVisitId(""),
  });

  /** Transitions into the operational Clinic Dashboard. */
  function enterDashboard() {
    if (useClinicStore.getState().clinic.liveConnectedServer) setSessionState("verified");
    if (view !== "dashboard") {
      setView("dashboard");
      setActiveTab("queue");
    }
    if (typeof window !== "undefined") {
      const host = window.location.hostname.toLowerCase();
      if (!host.startsWith("app.") && window.location.pathname !== "/dashboard") {
        window.history.pushState({}, "", "/dashboard");
      }
      window.scrollTo?.(0, 0);
    }
  }

  /** Opens the public hyperlocal geo-location doctor directory (/find). */
  function openFindDirectory() {
    setView("find_doctors");
    if (typeof window !== "undefined" && !window.location.hostname.startsWith("app.")) {
      window.history.pushState({}, "", "/find");
      window.scrollTo?.(0, 0);
    }
  }

  /** Returns from the clinic dashboard back to the docta.lk landing page. */
  function openLanding() {
    setView("landing");
    if (typeof window !== "undefined" && !window.location.hostname.startsWith("app.")) {
      window.history.pushState({}, "", "/");
      window.scrollTo?.(0, 0);
    }
  }

  /** Triggers browser print for any clinical document, receipt, or reception QR standee. */
  function triggerPrint(payload: PrintPayload) {
    setPrintPayload(payload);
    requestAnimationFrame(() => window.print());
  }

  const navItems: NavItemConfig[] = [
    { key: "queue", label: "1. Queue & Telehealth", icon: IconVideo, count: visits.length },
    { key: "emr", label: "2. EMR, Allergies & Case Sheet", icon: IconStethoscope },
    {
      key: "pharmacy",
      label: "3. Pharmacy & e-Rx",
      icon: IconPill,
      count: pharmacy.filter((p) => p.status === "Pending").length,
    },
    {
      key: "labs",
      label: "4. Lab Orders",
      icon: IconFlask,
      count: labs.filter((l) => l.status !== "Reported").length,
    },
    { key: "ipd", label: "5. Basic IPD / Day-Care Beds", icon: IconBed },
    {
      key: "callbacks",
      label: "6. Callbacks & Marketing",
      icon: IconPhoneCall,
      count: callbacks.filter((c) => c.status === "Pending").length,
    },
    { key: "catalog", label: "7. Catalog Management", icon: IconListDetails },
    { key: "patients", label: "8. Patient History", icon: IconUsers },
    {
      key: "billing",
      label: "9. Billing & Cash/UPI",
      icon: IconCashRegister,
      count: bills.filter((b) => b.mode === "Pending").length,
    },
    { key: "settings", label: "10. Hospital Settings & AYUSH", icon: IconSettings },
    { key: "growth", label: "11. Promote Clinic & Public Page", icon: IconSpeakerphone },
  ];

  const doctorInitials =
    clinic.doctor
      .replace(/^Dr\.?\s*/i, "")
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? "")
      .join("") || "DR";

  const screenFallback = (
    <Center py="xl">
      <Loader size="sm" />
    </Center>
  );

  if (view === "patient_call") {
    return (
      <Suspense fallback={screenFallback}>
        <PatientCallPage />
      </Suspense>
    );
  }
  if (view === "meet_addon") {
    return (
      <Suspense fallback={screenFallback}>
        <MeetAddonPanel />
      </Suspense>
    );
  }
  if (view === "public_doctor") {
    const external =
      typeof window !== "undefined" && window.location.pathname.toLowerCase().startsWith("/dr/");
    return (
      <Suspense fallback={screenFallback}>
        <PublicDoctorPage onBackToDashboard={external ? undefined : () => setView("dashboard")} />
      </Suspense>
    );
  }
  if (view === "find_doctors") {
    return (
      <Suspense fallback={screenFallback}>
        <FindDoctorsPage onBackHome={openLanding} onOpenSignup={() => openSignInModal("signup")} />
        {authOpened && (
          <AuthModal
            opened={authOpened}
            initialTab={authTab}
            onClose={closeAuth}
            onAuthenticated={enterDashboard}
          />
        )}
      </Suspense>
    );
  }
  if (view === "landing") {
    return (
      <Suspense fallback={screenFallback}>
        <LandingPage
          onEnterDashboard={enterDashboard}
          onOpenFindDirectory={openFindDirectory}
          onOpenSignIn={() => openSignInModal("login")}
        />
        {authOpened && (
          <AuthModal
            opened={authOpened}
            initialTab={authTab}
            onClose={closeAuth}
            onAuthenticated={enterDashboard}
          />
        )}
      </Suspense>
    );
  }

  const quickActions = [
    ...navItems.map((item) => ({
      id: `nav-${item.key}`,
      label: item.label,
      hint: "Open workspace",
      onRun: () => setActiveTab(item.key),
    })),
    { id: "profile", label: "Edit Doctor Profile", hint: "Clinic & bio", onRun: openProfile },
    { id: "tv", label: "Open Token TV Display", hint: "Waiting room", onRun: openTv },
  ];

  return (
    <>
      <Box className="no-print">
        <Box className="hms-banner">
          <Group justify="space-between" wrap="wrap" gap="xs">
            <Text size="xs">
              <strong>DocTalk Mini-HIMS · app.docta.lk</strong> — Need full-fledged multi-specialty
              HMS (IPD, ICU, OT, FEFO Pharmacy Stock, LIS, ABDM, GST Billing &amp; Offline Desktop)?
            </Text>
            <Anchor
              href="https://www.medbrains.in?utm_source=doctalk&utm_medium=app&utm_campaign=top_banner"
              target="_blank"
              rel="noopener noreferrer"
              size="xs"
              fw={700}
            >
              Checkout medbrains.in →
            </Anchor>
          </Group>
        </Box>

        <AppShell
          header={{ height: 60 }}
          navbar={{ width: 268, breakpoint: "md", collapsed: { mobile: !navOpened } }}
          padding="lg"
        >
          <AppHeader
            clinic={clinic}
            doctorInitials={doctorInitials}
            navOpened={navOpened}
            onToggleNav={toggleNav}
            onOpenLanding={openLanding}
            onOpenCmd={openCmd}
            onOpenGrowth={() => setActiveTab("growth")}
            onOpenProfile={openProfile}
            onOpenSignup={() => openSignInModal("signup")}
            onOpenFeat={openFeat}
            onClearDemoData={clearDemoData}
            onManualSync={() => void handleManualSync()}
            onSignOut={() => void handleSignOut()}
            syncing={syncing}
            sessionState={sessionState}
            isCloudVerified={isCloudVerified}
            colorScheme={colorScheme}
            onToggleColorScheme={toggleColorScheme}
          />
          <AppSidebar
            navItems={navItems}
            activeTab={activeTab}
            onSelectTab={(tab) => {
              setActiveTab(tab);
              closeNav();
            }}
            onOpenFindDoctors={openFindDirectory}
            onOpenFeat={openFeat}
          />
          <AppWorkspaceMain
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            selectedVisitId={selectedVisitId}
            setSelectedVisitId={setSelectedVisitId}
            openVideoOnEmr={openVideoOnEmr}
            setOpenVideoOnEmr={setOpenVideoOnEmr}
            isCloudVerified={isCloudVerified}
            sessionState={sessionState}
            hasLiveServer={Boolean(clinic.liveConnectedServer)}
            signedInUser={signedInUser}
            bills={bills}
            screenFallback={screenFallback}
            onOpenSignIn={() => openSignInModal("login")}
            onManualSync={() => void handleManualSync()}
            onSignOut={() => void handleSignOut()}
            onOpenProfile={openProfile}
            onOpenTv={openTv}
            onPreviewPublicPage={() => setView("public_doctor")}
            onOpenFindDirectory={openFindDirectory}
            onPrint={triggerPrint}
          />
        </AppShell>

        <Suspense fallback={null}>
          {authOpened && (
            <AuthModal
              opened={authOpened}
              initialTab={authTab}
              onClose={closeAuth}
              onAuthenticated={enterDashboard}
            />
          )}
          {profileOpened && <DoctorProfileModal opened={profileOpened} onClose={closeProfile} />}
          {featOpened && <FeatureRequestModal opened={featOpened} onClose={closeFeat} />}
          {tvOpened && <TokenTvModal opened={tvOpened} onClose={closeTv} />}
          {cmdOpened && (
            <QuickCommandModal
              opened={cmdOpened}
              onClose={closeCmd}
              actions={quickActions}
              onOpenPatientEmr={(visitId) => {
                setSelectedVisitId(visitId);
                setActiveTab("emr");
              }}
            />
          )}
        </Suspense>
      </Box>
      <PrintableSheet payload={printPayload} clinic={clinic} />
    </>
  );
}
