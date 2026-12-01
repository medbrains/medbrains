import { NAV_GROUPS } from "@/config/navigation";

export interface ModuleTarget {
  label: string;
  path: string;
}

/** Every screen the navigation routes to, once each, as label + path. Shared by the mock specs. */
export function flattenModuleTargets(): ModuleTarget[] {
  const targets: ModuleTarget[] = [];

  for (const group of NAV_GROUPS) {
    for (const item of group.items) {
      if (item.children?.length) {
        for (const child of item.children) {
          targets.push({ label: child.i18nKey, path: child.path });
        }
        continue;
      }

      targets.push({ label: item.i18nKey, path: item.path });
    }
  }

  const seen = new Set<string>();
  return targets.filter((target) => {
    if (seen.has(target.path)) {
      return false;
    }
    seen.add(target.path);
    return true;
  });
}
