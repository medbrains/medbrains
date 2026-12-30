/**
 * Shared DocTalk shell types, route detection, snapshot builder, and lazy screen registry.
 */
import { lazy } from "react";
import { useClinicStore } from "./store/clinicStore";

export type TabKey =
  | "queue"
  | "emr"
  | "pharmacy"
  | "labs"
  | "ipd"
  | "callbacks"
  | "catalog"
  | "patients"
  | "billing"
  | "settings"
  | "growth";

export type AppView =
  "landing" | "dashboard" | "public_doctor" | "find_doctors" | "patient_call" | "meet_addon";

export const LandingPage = lazy(() =>
  import("./screens/LandingPage").then((m) => ({ default: m.LandingPage })),
);
export const PublicDoctorPage = lazy(() =>
  import("./screens/PublicDoctorPage").then((m) => ({ default: m.PublicDoctorPage })),
);
export const FindDoctorsPage = lazy(() =>
  import("./screens/FindDoctorsPage").then((m) => ({ default: m.FindDoctorsPage })),
);
export const PatientCallPage = lazy(() =>
  import("./screens/PatientCallPage").then((m) => ({ default: m.PatientCallPage })),
);
export const MeetAddonPanel = lazy(() =>
  import("./screens/MeetAddonPanel").then((m) => ({ default: m.MeetAddonPanel })),
);
export const DoctorGrowthScreen = lazy(() =>
  import("./screens/DoctorGrowthScreen").then((m) => ({ default: m.DoctorGrowthScreen })),
);
export const AuthModal = lazy(() =>
  import("./components/AuthModal").then((m) => ({ default: m.AuthModal })),
);
export const DoctorProfileModal = lazy(() =>
  import("./components/DoctorProfileModal").then((m) => ({ default: m.DoctorProfileModal })),
);
export const FeatureRequestModal = lazy(() =>
  import("./components/FeatureAndTvModals").then((m) => ({ default: m.FeatureRequestModal })),
);
export const TokenTvModal = lazy(() =>
  import("./components/FeatureAndTvModals").then((m) => ({ default: m.TokenTvModal })),
);
export const QuickCommandModal = lazy(() =>
  import("./components/QuickCommandModal").then((m) => ({ default: m.QuickCommandModal })),
);
export const QueueScreen = lazy(() =>
  import("./screens/QueueScreen").then((m) => ({ default: m.QueueScreen })),
);
export const EmrScreen = lazy(() =>
  import("./screens/EmrScreen").then((m) => ({ default: m.EmrScreen })),
);
export const PharmacyScreen = lazy(() =>
  import("./screens/PharmacyAndLabsScreens").then((m) => ({ default: m.PharmacyScreen })),
);
export const LabsScreen = lazy(() =>
  import("./screens/PharmacyAndLabsScreens").then((m) => ({ default: m.LabsScreen })),
);
export const IpdScreen = lazy(() =>
  import("./screens/IpdScreen").then((m) => ({ default: m.IpdScreen })),
);
export const CallbacksScreen = lazy(() =>
  import("./screens/CallbacksScreen").then((m) => ({ default: m.CallbacksScreen })),
);
export const CatalogScreen = lazy(() =>
  import("./screens/CatalogScreen").then((m) => ({ default: m.CatalogScreen })),
);
export const PatientsScreen = lazy(() =>
  import("./screens/PatientsScreen").then((m) => ({ default: m.PatientsScreen })),
);
export const BillingScreen = lazy(() =>
  import("./screens/BillingScreen").then((m) => ({ default: m.BillingScreen })),
);
export const SettingsScreen = lazy(() =>
  import("./screens/SettingsScreen").then((m) => ({ default: m.SettingsScreen })),
);

/** Determines whether the current URL should open landing, call room, Meet Add-on, or dashboard. */
export function detectInitialView(): AppView {
  if (typeof window === "undefined") return "dashboard";
  const host = window.location.hostname.toLowerCase();
  const path = window.location.pathname.toLowerCase();
  if (path.startsWith("/call/")) return "patient_call";
  if (path.startsWith("/meet-addon")) return "meet_addon";
  if (path.startsWith("/dr/")) return "public_doctor";
  if (path.startsWith("/find")) return "find_doctors";
  if (host.startsWith("app.") || host.includes("doctalk-app")) return "dashboard";
  if (path.startsWith("/dashboard") || path.startsWith("/app")) return "dashboard";
  if (host === "docta.lk" || host === "www.docta.lk" || host.includes("doctalk.pages.dev")) {
    return "landing";
  }
  return "dashboard";
}

/** Captures the current clinic store snapshot for multi-device PostgreSQL sync. */
export function buildCurrentSnapshot() {
  const s = useClinicStore.getState();
  return {
    updatedAt: new Date().toISOString(),
    clinic: s.clinic,
    visits: s.visits,
    caseSheets: s.caseSheets,
    pharmacy: s.pharmacy,
    labs: s.labs,
    beds: s.beds,
    callbacks: s.callbacks,
    catalogMeds: s.catalogMeds,
    catalogLabs: s.catalogLabs,
    bills: s.bills,
    offerings: s.offerings,
  };
}
