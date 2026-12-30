import { Group, SimpleGrid, Skeleton, Stack, Text } from "@mantine/core";
import { useReducedMotion } from "@mantine/hooks";
import { useModuleStore, usePermissionStore } from "@medbrains/stores";
import { BRICK_MANIFESTS, type LauncherResponse } from "@medbrains/types";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate } from "react-router";
import { QueryError } from "@/components/QueryError";
import { Button } from "@/components/ui";
import type { NavItemConfig } from "@/config/navigation";
import { NAV_GROUPS } from "@/config/navigation";
import { AppTile } from "@/features/launcher/AppTile";
import { FavouriteChip } from "@/features/launcher/FavouriteChip";
import { LauncherHeader } from "@/features/launcher/LauncherHeader";
import { LauncherSection } from "@/features/launcher/LauncherSection";
import styles from "@/features/launcher/launcher.module.scss";
import {
  administrationEntry,
  type LauncherApp,
  launcherApps,
  visibleFavourites,
  visibleScreens,
} from "@/features/launcher/launcherModel";
import { NeedsYouNow } from "@/features/launcher/NeedsYouNow";
import { useLauncherData, useToggleFavourite } from "@/features/launcher/useFavourites";
import { WaitingForYou } from "@/features/launcher/WaitingForYou";
import { needsNow, useMyWork, visibleItems } from "@/features/launcher/workModel";

/** Six app tiles a row on a desktop, as on the board, down to two on a phone. */
const APP_COLS = { base: 2, sm: 3, md: 4, lg: 6 };

type AppCategory = "all" | "clinical" | "diagnostics" | "operations";

const CLINICAL_BRICKS = new Set([
  "opd",
  "ipd",
  "emergency",
  "doctor",
  "nursing",
  "icu",
  "ot",
  "care",
  "maternity",
  "dialysis",
  "rehab",
  "camp",
]);
const DIAGNOSTICS_BRICKS = new Set(["lab", "radiology", "blood_bank", "pharmacy"]);

/** Maps a brick code to a top-level launcher filter group. */
function brickCategory(brick: string): Exclude<AppCategory, "all"> {
  if (CLINICAL_BRICKS.has(brick)) return "clinical";
  if (DIAGNOSTICS_BRICKS.has(brick)) return "diagnostics";
  return "operations";
}

/** What the signed-in person may open now, by the side panel's rule. */
interface ViewerDoors {
  screens: NavItemConfig[];
  apps: LauncherApp[];
  /** Their first Administration screen, when they have one. */
  admin?: NavItemConfig;
}

/**
 * The screens, apps and Administration door the person may open now. It reads
 * the permission set and the switched-off bricks, so a change to either
 * redraws the launcher.
 */
function useViewerDoors(): ViewerDoors {
  const permissions = usePermissionStore((s) => s.userPermissions);
  const hasPermission = usePermissionStore((s) => s.hasPermission);
  const disabledModules = useModuleStore((s) => s.disabledModules);
  // biome-ignore lint/correctness/useExhaustiveDependencies: permissions drives hasPermission's answer
  return useMemo(() => {
    const viewer = { hasPermission, disabledModules };
    const screens = visibleScreens(NAV_GROUPS, viewer);
    const admin = administrationEntry(NAV_GROUPS, viewer);
    return { screens, apps: launcherApps(screens), admin };
  }, [permissions, hasPermission, disabledModules]);
}

/** Skeleton tiles while the launcher loads. */
function TileSkeletons() {
  const { t } = useTranslation("nav");
  const reduceMotion = useReducedMotion();
  return (
    <SimpleGrid cols={APP_COLS} aria-busy="true" aria-label={t("launcherLoading")}>
      {[0, 1, 2, 3, 4, 5].map((n) => (
        <Skeleton key={n} height={112} animate={!reduceMotion} />
      ))}
    </SimpleGrid>
  );
}

/** The person's starred screens they can still open, filtered live by search query. */
function FavouritesSection({
  data,
  screens,
  query,
}: {
  data: LauncherResponse;
  screens: NavItemConfig[];
  query: string;
}) {
  const { t } = useTranslation("nav");
  const toggle = useToggleFavourite();
  const q = query.trim().toLowerCase();
  const favourites = useMemo(() => {
    const list = visibleFavourites(data.favourites, screens);
    if (!q) return list;
    return list.filter((item) => {
      const label = t(item.i18nKey).toLowerCase();
      const app = (BRICK_MANIFESTS[item.moduleCode ?? ""]?.name ?? "").toLowerCase();
      return label.includes(q) || app.includes(q);
    });
  }, [data.favourites, screens, q, t]);

  return (
    <LauncherSection title={t("groupFavorites")} aside={t("launcherFavouritesNote")}>
      {favourites.length === 0 ? (
        <Text size="sm" c="dimmed">
          {q ? "No starred screens match your filter." : t("launcherNoFavourites")}
        </Text>
      ) : (
        <Group gap="xs">
          {favourites.map((item) => (
            <FavouriteChip
              key={item.path}
              label={t(item.i18nKey)}
              path={item.path}
              app={BRICK_MANIFESTS[item.moduleCode ?? ""]?.name}
              unstarLabel={t("favouriteRemoveNamed", { label: t(item.i18nKey) })}
              isUnstarPending={toggle.isPending}
              onUnstar={() => toggle.mutate({ path: item.path, starred: false })}
            />
          ))}
        </Group>
      )}
    </LauncherSection>
  );
}

/** One tile per app, then Administration for those who have it; hidden, never greyed. */
function AppsSection({ doors, query }: { doors: ViewerDoors; query: string }) {
  const { t } = useTranslation("nav");
  const [category, setCategory] = useState<AppCategory>("all");
  const { apps, admin } = doors;
  const q = query.trim().toLowerCase();

  const filteredApps = useMemo(
    () =>
      apps.filter((app) => {
        if (category !== "all" && brickCategory(app.brick) !== category) return false;
        if (!q) return true;
        const name = (BRICK_MANIFESTS[app.brick]?.name ?? t(app.home.i18nKey)).toLowerCase();
        return name.includes(q) || app.brick.toLowerCase().includes(q);
      }),
    [apps, category, q, t],
  );
  const showAdmin =
    Boolean(admin) &&
    (category === "all" || category === "operations") &&
    (!q || t("admin").toLowerCase().includes(q));
  const showFilters = apps.length > 4;

  return (
    <LauncherSection
      title={t("launcherApps")}
      rightControl={
        showFilters ? (
          <Group gap={6} wrap="wrap">
            {(["all", "clinical", "diagnostics", "operations"] as const).map((cat) => (
              <Button
                key={cat}
                size="xs"
                tone={category === cat ? "primary" : "ghost"}
                onClick={() => setCategory(cat)}
              >
                {cat === "all"
                  ? "All"
                  : cat === "clinical"
                    ? "Clinical"
                    : cat === "diagnostics"
                      ? "Diagnostics"
                      : "Operations"}
              </Button>
            ))}
          </Group>
        ) : undefined
      }
    >
      {apps.length === 0 && !admin ? (
        <Text c="dimmed">{t("launcherNoApps")}</Text>
      ) : filteredApps.length === 0 && !showAdmin ? (
        <Text size="sm" c="dimmed">
          No apps match your filter.
        </Text>
      ) : (
        <SimpleGrid cols={APP_COLS} spacing="sm">
          {filteredApps.map((app) => (
            <AppTile
              key={app.brick}
              label={BRICK_MANIFESTS[app.brick]?.name ?? t(app.home.i18nKey)}
              path={app.home.path}
              icon={app.home.icon}
            />
          ))}
          {admin && showAdmin && (
            <AppTile label={t("admin")} path={admin.path} icon="IconSettings" />
          )}
        </SimpleGrid>
      )}
      <Text size="xs" c="dimmed">
        {t("launcherAppsNote")}
      </Text>
    </LauncherSection>
  );
}

/**
 * Stitch-designed web home after sign-in: workspace context header with live filter,
 * critical safety strip (only when needed), Waiting for you KPI action cards,
 * Favourites rail, and the 6-column Carbon app tile grid.
 */
export default function LauncherPage() {
  const { t } = useTranslation("nav");
  const [query, setQuery] = useState("");
  const doors = useViewerDoors();
  const launcher = useLauncherData();
  const work = useMyWork();
  const disabledModules = useModuleStore((s) => s.disabledModules);
  const items = useMemo(
    () => (work.data ? visibleItems(work.data, disabledModules) : []),
    [work.data, disabledModules],
  );
  const now = useMemo(() => needsNow(items), [items]);

  const onlyApp = doors.apps.length === 1 && !doors.admin ? doors.apps[0] : undefined;
  if (onlyApp && work.isSuccess && now.length === 0) {
    return <Navigate to={onlyApp.home.path} replace />;
  }
  if (onlyApp && work.isPending) return <TileSkeletons />;

  return (
    <Stack gap="xl" className={styles.page}>
      <LauncherHeader query={query} onQueryChange={setQuery} />
      <NeedsYouNow items={now} />
      <WaitingForYou work={work} items={items} />
      {launcher.isError ? (
        <QueryError
          error={launcher.error}
          onRetry={() => void launcher.refetch()}
          title={t("launcherLoadFailed")}
        />
      ) : launcher.isPending ? (
        <TileSkeletons />
      ) : (
        <>
          <FavouritesSection data={launcher.data} screens={doors.screens} query={query} />
          <AppsSection doors={doors} query={query} />
        </>
      )}
    </Stack>
  );
}
