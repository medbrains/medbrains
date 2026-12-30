/** Lazy-loaded platform and intelligence pages mounted by `AuthedRoutes`. */
import { lazy } from "react";

/** Control plane onboarding, SOP, pricing, and PQ lease console. */
export const ControlPlanePage = lazy(() =>
  import("../pages/control-plane").then((m) => ({ default: m.ControlPlanePage })),
);
/** Health intelligence summary page. */
export const HealthIntelPage = lazy(() =>
  import("../pages/health-intel").then((m) => ({ default: m.HealthIntelPage })),
);
/** Health pulse overview page. */
export const HealthPulsePage = lazy(() =>
  import("../pages/health-pulse").then((m) => ({ default: m.HealthPulsePage })),
);
