/** Inline HIS staff onboarding card inside Control Plane Studio (CP-2b.2b). */
import { zodResolver } from "@hookform/resolvers/zod";
import { Group, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import { type HisStaffQuickAddValues, hisStaffQuickAddSchema } from "@medbrains/schemas";
import { useHasPermission } from "@medbrains/stores";
import { type CustomRole, P } from "@medbrains/types";
import { IconUserPlus } from "@tabler/icons-react";
import { type Control, Controller, type FieldErrors, useForm } from "react-hook-form";
import { Alert, Badge, Button, Card, Input, NewPasswordField, Select } from "@/components/ui";
import { useCreateStaffUserMutation, useHisRolesQuery } from "./his-setup.queries";

const EMPTY_STAFF: HisStaffQuickAddValues = {
  full_name: "",
  username: "",
  email: "",
  password: "",
  role: "",
};

const TEXT_FIELDS = [
  { name: "full_name", label: "Full name", placeholder: "Dr. Priya Nair", type: "text" },
  { name: "username", label: "Username", placeholder: "dr.priya", type: "text" },
  { name: "email", label: "Work email", placeholder: "priya@hospital.org", type: "email" },
] as const;

/** Renders staff identity, password, and active hospital role inputs. */
function StaffFormFields({
  control,
  errors,
  roleOptions,
  rolesDisabled,
}: {
  control: Control<HisStaffQuickAddValues>;
  errors: FieldErrors<HisStaffQuickAddValues>;
  roleOptions: { value: string; label: string }[];
  rolesDisabled: boolean;
}) {
  return (
    <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
      {TEXT_FIELDS.map((spec) => (
        <Controller
          key={spec.name}
          name={spec.name}
          control={control}
          render={({ field }) => (
            <Input
              label={spec.label}
              placeholder={spec.placeholder}
              type={spec.type}
              error={errors[spec.name]?.message}
              {...field}
            />
          )}
        />
      ))}
      <Controller
        name="password"
        control={control}
        render={({ field }) => (
          <NewPasswordField
            label="Temporary password"
            placeholder="Minimum 12 characters"
            error={errors.password?.message}
            {...field}
          />
        )}
      />
      <Controller
        name="role"
        control={control}
        render={({ field }) => (
          <Select
            label="Hospital role"
            placeholder="Select doctor, nurse, pharmacist..."
            data={roleOptions}
            disabled={rolesDisabled}
            value={field.value || null}
            onChange={(v) => field.onChange(v ?? "")}
            error={errors.role?.message}
          />
        )}
      />
    </SimpleGrid>
  );
}

/** Maps active hospital roles into deduplicated Select options keyed by role code. */
function activeRoleOptions(roles: readonly CustomRole[] | undefined) {
  if (!roles) return [];
  return Array.from(
    new Map(
      roles.filter((r) => r.is_active).map((r) => [r.code, { value: r.code, label: r.name }]),
    ).values(),
  );
}

/** Quick staff onboarding form creating doctors, nurses, pharmacists, and admin users inline. */
export function StaffQuickAddCard() {
  const canCreate = useHasPermission(P.ADMIN.USERS.CREATE);
  const canListRoles = useHasPermission(P.ADMIN.ROLES.LIST);
  const rolesQuery = useHisRolesQuery(canListRoles);
  const createMutation = useCreateStaffUserMutation();
  const form = useForm<HisStaffQuickAddValues>({
    resolver: zodResolver(hisStaffQuickAddSchema),
    defaultValues: EMPTY_STAFF,
  });

  const activeRoles = activeRoleOptions(rolesQuery.data);
  const canSubmit = canCreate && canListRoles && !rolesQuery.isError && activeRoles.length > 0;

  const submitStaff = form.handleSubmit((values) => {
    createMutation.mutate(values, {
      onSuccess: () => form.reset({ ...EMPTY_STAFF, role: values.role }),
    });
  });

  return (
    <Card padding="md" withBorder data-testid="his-staff-add-card">
      <form onSubmit={(e) => void submitStaff(e)}>
        <Stack gap="sm">
          <Group justify="space-between" wrap="wrap">
            <Group gap="xs">
              <IconUserPlus size={20} />
              <Title order={4}>Add hospital staff & roles</Title>
            </Group>
            <Badge tone="neutral">{activeRoles.length} active role(s)</Badge>
          </Group>
          <Text size="xs" c="dimmed">
            Onboard doctors, nurses, pharmacists, lab technicians, and billing staff directly into
            your HIS tenant. The selected role stays pre-filled for rapid batch entry.
          </Text>
          <StaffFormFields
            control={form.control}
            errors={form.formState.errors}
            roleOptions={activeRoles}
            rolesDisabled={!canListRoles || activeRoles.length === 0}
          />
          {canListRoles && rolesQuery.isError && (
            <Alert tone="danger" title="Could not load roles">
              Refresh or check role list permissions before adding staff.
            </Alert>
          )}
          {canListRoles &&
            !rolesQuery.isPending &&
            !rolesQuery.isError &&
            activeRoles.length === 0 && (
              <Alert tone="warning" title="No active roles found">
                Seed clinical setup or create at least one active role before adding staff.
              </Alert>
            )}
          {createMutation.isSuccess && (
            <Alert tone="success" title="Staff account created">
              Added {createMutation.data.full_name} ({createMutation.data.username}) as{" "}
              {createMutation.data.role}.
            </Alert>
          )}
          {createMutation.isError && (
            <Alert tone="danger" title="Staff creation failed">
              {createMutation.error instanceof Error
                ? createMutation.error.message
                : "Retry adding staff."}
            </Alert>
          )}
          <Group justify="flex-end">
            <Button
              type="submit"
              tone="primary"
              loading={createMutation.isPending}
              disabled={!canSubmit}
            >
              Add staff user
            </Button>
          </Group>
        </Stack>
      </form>
    </Card>
  );
}
