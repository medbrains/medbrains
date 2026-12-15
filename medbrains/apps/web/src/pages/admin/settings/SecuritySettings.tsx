import { Card, Checkbox, Group, Loader, Stack, Text, Title } from "@mantine/core";
import { useHasPermission } from "@medbrains/stores";
import { P } from "@medbrains/types";
import { IconAlertTriangle, IconDeviceFloppy, IconShieldLock } from "@tabler/icons-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { QueryError } from "@/components/QueryError";
import { Alert, Badge, Button, toast } from "@/components/ui";
import { tenantSettingsService } from "@/services/tenantSettings.service";

type MfaPolicy = Awaited<ReturnType<typeof tenantSettingsService.getMfaPolicy>>;
type RoleStatus = MfaPolicy["roles"][number];

/** Checks whether two role-code arrays represent the same set of roles. */
function sameRoleSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((code) => setA.has(code));
}

/** Renders the enrollment count badge for a single role row. */
function RoleEnrollmentBadge({ item, required }: { item: RoleStatus; required: boolean }) {
  if (item.total_users === 0) {
    return (
      <Badge tone="neutral" size="sm">
        No active users
      </Badge>
    );
  }
  if (item.unenrolled_users === 0) {
    return (
      <Badge tone="success" size="sm">
        All {item.total_users} enrolled
      </Badge>
    );
  }
  return (
    <Badge tone={required ? "warning" : "neutral"} size="sm">
      {item.unenrolled_users} of {item.total_users} not enrolled yet
    </Badge>
  );
}

/** Interactive role-selection card rendered once the tenant MFA policy has loaded. */
function SecurityPolicyEditor({ policy }: { policy: MfaPolicy }) {
  const queryClient = useQueryClient();
  const [draftRoles, setDraftRoles] = useState<string[] | null>(null);

  const selectedRoles = draftRoles ?? policy.required_roles;
  const selectedSet = useMemo(() => new Set(selectedRoles), [selectedRoles]);
  const isDirty = useMemo(
    () => draftRoles !== null && !sameRoleSet(draftRoles, policy.required_roles),
    [draftRoles, policy.required_roles],
  );
  const affectedUnenrolled = useMemo(
    () =>
      policy.roles
        .filter((row) => selectedSet.has(row.role))
        .reduce((sum, row) => sum + row.unenrolled_users, 0),
    [policy.roles, selectedSet],
  );

  const saveMutation = useMutation({
    mutationFn: (required_roles: string[]) =>
      tenantSettingsService.updateMfaPolicy({ required_roles }),
    onSuccess: (updated) => {
      queryClient.setQueryData(["mfa-policy"], updated);
      setDraftRoles(null);
      toast.success("Two-factor sign-in policy saved for this hospital.", {
        title: "Security policy updated",
      });
    },
    onError: (err: Error) => {
      toast.error(err.message || "Could not save two-factor policy", { title: "Save failed" });
    },
  });

  /** Adds or removes a role code from the pending MFA policy selection. */
  const toggleRole = (role: string, checked: boolean) => {
    const base = draftRoles ?? policy.required_roles;
    setDraftRoles(
      checked ? Array.from(new Set([...base, role])) : base.filter((code) => code !== role),
    );
  };

  return (
    <Stack gap="md">
      <Card withBorder p="md">
        <Stack gap="md">
          <Group justify="space-between" align="flex-start">
            <Stack gap={2}>
              <Title order={5}>Mandatory two-factor sign-in by role</Title>
              <Text size="xs" c="dimmed">
                Users in a chosen role who have not set up an authenticator app are blocked at
                sign-in until they finish enrollment at /mfa-enroll. Applies to this hospital only.
              </Text>
            </Stack>
            <Button
              tone="primary"
              leftSection={<IconDeviceFloppy size={16} />}
              disabled={!isDirty}
              loading={saveMutation.isPending}
              onClick={() => saveMutation.mutate(selectedRoles)}
            >
              Save policy
            </Button>
          </Group>

          {affectedUnenrolled > 0 && (
            <Alert icon={<IconAlertTriangle size={16} />} tone="warning">
              {affectedUnenrolled} active {affectedUnenrolled === 1 ? "user" : "users"} in the
              selected {selectedRoles.length === 1 ? "role has" : "roles have"} not enrolled in
              two-factor sign-in yet and will be prompted to enrol on next sign-in.
            </Alert>
          )}

          <Stack gap="xs">
            {policy.roles.map((item) => {
              const required = selectedSet.has(item.role);
              return (
                <Group key={item.role} justify="space-between" wrap="nowrap" py={4}>
                  <Checkbox
                    label={item.display_name}
                    description={item.role}
                    checked={required}
                    onChange={(event) => toggleRole(item.role, event.currentTarget.checked)}
                  />
                  <RoleEnrollmentBadge item={item} required={required} />
                </Group>
              );
            })}
          </Stack>
        </Stack>
      </Card>
    </Stack>
  );
}

/**
 * Admin Settings -> Security screen for per-role mandatory two-factor sign-in
 * (`security.mfa_required_roles`, #6060). Gated strictly on `admin.settings.general.manage`.
 */
export function SecuritySettings() {
  const canManage = useHasPermission(P.ADMIN.SETTINGS_GENERAL_MANAGE);
  const policyQuery = useQuery({
    queryKey: ["mfa-policy"],
    queryFn: () => tenantSettingsService.getMfaPolicy(),
    enabled: canManage,
  });

  if (!canManage) {
    return (
      <Alert icon={<IconShieldLock size={20} />} tone="warning">
        You do not have permission to view or change two-factor sign-in policy for this hospital.
      </Alert>
    );
  }
  if (policyQuery.isLoading) return <Loader size="sm" />;
  if (policyQuery.isError || !policyQuery.data) {
    return (
      <QueryError
        error={policyQuery.error}
        title="Two-factor sign-in policy didn't load"
        onRetry={() => void policyQuery.refetch()}
      />
    );
  }
  return <SecurityPolicyEditor policy={policyQuery.data} />;
}
