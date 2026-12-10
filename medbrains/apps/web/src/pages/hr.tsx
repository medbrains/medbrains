import { Tabs } from "@mantine/core";
import { useHasPermission } from "@medbrains/stores";
import { P } from "@medbrains/types";
import { IconIdBadge2 } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { PageHeader } from "@/components";
import { OverflowTabBar } from "@/components/ui";
import { useRequirePermission } from "@/hooks/useRequirePermission";
import { AttendanceTab } from "./hr/attendance-tab";
import { ComplianceTab } from "./hr/compliance-tab";
import { DutyHoursTab } from "./hr/duty-hours-tab";
import { EmployeesTab } from "./hr/employees-tab";
import { GeofenceTab } from "./hr/geofence-tab";
import { HolidaysTab } from "./hr/holidays-tab";
import { buildHrTabs } from "./hr/hr-tabs";
import { LeaveCalendarTab } from "./hr/leave-calendar-tab";
import { LeaveTab } from "./hr/leave-tab";
import { RosterTab } from "./hr/roster-tab";
import { TrainingTab } from "./hr/training-tab";

export function HrPage() {
  useRequirePermission(P.HR.EMPLOYEES_LIST);

  const canCreateEmployee = useHasPermission(P.HR.EMPLOYEES_CREATE);
  const canManageCredentials = useHasPermission(P.HR.CREDENTIALS_MANAGE);
  const canManageAttendance = useHasPermission(P.HR.ATTENDANCE_MANAGE);
  const canListLeave = useHasPermission(P.HR.LEAVE_LIST);
  const canCreateLeave = useHasPermission(P.HR.LEAVE_CREATE);
  const canApproveLeave = useHasPermission(P.HR.LEAVE_APPROVE);
  const canManageLeave = useHasPermission(P.HR.LEAVE_MANAGE);
  const canManageRoster = useHasPermission(P.HR.ROSTER_MANAGE);
  const canManageOnCall = useHasPermission(P.HR.ON_CALL_MANAGE);
  const canManageTraining = useHasPermission(P.HR.TRAINING_MANAGE);
  const canManageAppraisal = useHasPermission(P.HR.APPRAISAL_MANAGE);
  const canManageGeofence = useHasPermission(P.HR.ATTENDANCE_GEOFENCE_MANAGE);
  const canManageHolidays = useHasPermission(P.HR.HOLIDAY_MANAGE);

  const [activeTab, setActiveTab] = useState<string | null>(
    canListLeave ? "calendar" : "employees",
  );
  const hrTabs = useMemo(
    () =>
      buildHrTabs({
        leave: canListLeave,
        holidays: canManageHolidays,
        geofence: canManageGeofence,
      }),
    [canListLeave, canManageHolidays, canManageGeofence],
  );

  return (
    <div>
      <PageHeader
        title="HR & Staff Management"
        subtitle="Employee directory, attendance, leave, roster, training, and compliance"
        icon={<IconIdBadge2 size={20} stroke={1.5} />}
        color="violet"
      />

      <Tabs value={activeTab} onChange={setActiveTab}>
        <OverflowTabBar
          items={hrTabs}
          activeTab={activeTab ?? "employees"}
          onSelectTab={setActiveTab}
        />

        {canListLeave && (
          <Tabs.Panel value="calendar">
            <LeaveCalendarTab
              canCreate={canCreateLeave}
              canApprove={canApproveLeave}
              canManage={canManageLeave}
            />
          </Tabs.Panel>
        )}
        <Tabs.Panel value="employees">
          <EmployeesTab canCreate={canCreateEmployee} canManageCredentials={canManageCredentials} />
        </Tabs.Panel>
        <Tabs.Panel value="attendance">
          <AttendanceTab canManage={canManageAttendance} />
        </Tabs.Panel>
        <Tabs.Panel value="duty-hours">
          <DutyHoursTab />
        </Tabs.Panel>
        <Tabs.Panel value="leave">
          <LeaveTab
            canCreate={canCreateLeave}
            canApprove={canApproveLeave}
            canManage={canManageLeave}
          />
        </Tabs.Panel>
        {canManageHolidays && (
          <Tabs.Panel value="holidays">
            <HolidaysTab />
          </Tabs.Panel>
        )}
        <Tabs.Panel value="roster">
          <RosterTab canManage={canManageRoster} canManageOnCall={canManageOnCall} />
        </Tabs.Panel>
        <Tabs.Panel value="training">
          <TrainingTab canManage={canManageTraining} />
        </Tabs.Panel>
        {canManageGeofence && (
          <Tabs.Panel value="geofence">
            <GeofenceTab />
          </Tabs.Panel>
        )}
        <Tabs.Panel value="compliance">
          <ComplianceTab
            canManageCredentials={canManageCredentials}
            canManageAppraisal={canManageAppraisal}
          />
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}
