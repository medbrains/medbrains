import { Tabs } from "@mantine/core";
import { useHasPermission } from "@medbrains/stores";
import { P } from "@medbrains/types";
import { IconFileAnalytics } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components";
import { OverflowTabBar } from "@/components/ui";
import { useRequirePermission } from "@/hooks/useRequirePermission";
import { AccessAlertsTab } from "./audit/AccessAlertsTab";
import { AccessLogTab } from "./audit/AccessLogTab";
import { AuditLogTab } from "./audit/AuditLogTab";
import { AuditStatsTab } from "./audit/AuditStatsTab";
import { buildAuditTabs } from "./audit/audit-tabs";
import { BreakGlassReviewTab } from "./audit/BreakGlassReviewTab";
import { ChainIntegrityTab } from "./audit/ChainIntegrityTab";
import { DataProcessorsTab } from "./audit/DataProcessorsTab";
import { EntityTimelineTab } from "./audit/EntityTimelineTab";
import { PrivacyRequestsTab } from "./audit/PrivacyRequestsTab";
import { UserActivityTab } from "./audit/UserActivityTab";

export function AuditPage() {
  useRequirePermission(P.AUDIT.LOG_VIEW);

  const canViewAccess = useHasPermission(P.AUDIT.ACCESS_VIEW);
  const canReviewBreakGlass = useHasPermission(P.AUDIT.BREAK_GLASS_REVIEW);
  const canSeePrivacyRequests = useHasPermission(P.PATIENTS.PRIVACY_REQUESTS_LIST);
  const canSeeProcessors = useHasPermission(P.AUDIT.PROCESSORS_LIST);

  const [activeTab, setActiveTab] = useState("log");
  const auditTabs = useMemo(
    () =>
      buildAuditTabs({
        access: canViewAccess,
        breakGlass: canReviewBreakGlass,
        privacy: canSeePrivacyRequests,
        processors: canSeeProcessors,
      }),
    [canViewAccess, canReviewBreakGlass, canSeePrivacyRequests, canSeeProcessors],
  );

  return (
    <div>
      <PageHeader
        title="Audit Trail"
        subtitle="Track all system changes and access"
        icon={<IconFileAnalytics size={28} />}
      />
      <Tabs value={activeTab} onChange={(v) => v && setActiveTab(v)}>
        <OverflowTabBar items={auditTabs} activeTab={activeTab} onSelectTab={setActiveTab} />

        <Tabs.Panel value="log" pt="md">
          <AuditLogTab />
        </Tabs.Panel>
        <Tabs.Panel value="user-activity" pt="md">
          <UserActivityTab />
        </Tabs.Panel>
        {canViewAccess && (
          <Tabs.Panel value="access" pt="md">
            <AccessLogTab />
          </Tabs.Panel>
        )}
        {canViewAccess && (
          <Tabs.Panel value="access-alerts" pt="md">
            <AccessAlertsTab />
          </Tabs.Panel>
        )}
        {canReviewBreakGlass && (
          <Tabs.Panel value="break-glass" pt="md">
            <BreakGlassReviewTab />
          </Tabs.Panel>
        )}
        {canSeeProcessors && (
          <Tabs.Panel value="processors" pt="md">
            <DataProcessorsTab />
          </Tabs.Panel>
        )}
        {canSeePrivacyRequests && (
          <Tabs.Panel value="privacy-requests" pt="md">
            <PrivacyRequestsTab />
          </Tabs.Panel>
        )}
        <Tabs.Panel value="integrity" pt="md">
          <ChainIntegrityTab />
        </Tabs.Panel>
        <Tabs.Panel value="stats" pt="md">
          <AuditStatsTab />
        </Tabs.Panel>
        <Tabs.Panel value="timeline" pt="md">
          <EntityTimelineTab />
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}
