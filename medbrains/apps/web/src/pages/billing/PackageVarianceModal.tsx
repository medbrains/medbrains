import { Group, NumberInput, Stack, TextInput } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { billingApi } from "@medbrains/api/modules/billing";
import { IconScale } from "@tabler/icons-react";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Badge, Button, Modal } from "@/components/ui";

interface VarianceResult {
  patient_billable_total: string;
  billable_exclusions_total: string;
  package_margin: string;
  extra_los_days: number;
  cost_overrun_alert: boolean;
  lines: Array<{ code: string; disposition: string; billable_extra: string }>;
}

/** Displays package variance alert and per-line disposition badges. */
function VarianceSummary({ report }: { report: VarianceResult }) {
  return (
    <Stack gap="xs">
      <Alert
        tone={report.cost_overrun_alert ? "warning" : "success"}
        title={
          report.cost_overrun_alert
            ? "Overrun alert: internal cost reached 85%"
            : "Margin within threshold"
        }
      >
        Billable: {report.patient_billable_total} • Extras: {report.billable_exclusions_total} •
        Margin: {report.package_margin} • Extra LOS: {report.extra_los_days}d
      </Alert>
      <Group gap="xs">
        {report.lines.map((line) => (
          <Badge
            key={line.code}
            tone={line.disposition === "within_package" ? "success" : "warning"}
          >
            {line.code}: {line.disposition} (+{line.billable_extra})
          </Badge>
        ))}
      </Group>
    </Stack>
  );
}

interface PackageFormState {
  price: number;
  cap: number;
  incLos: number;
  actLos: number;
  ot: number;
  cons: number;
  imp: number;
  excl: string;
}

const DEFAULT_PKG: PackageFormState = {
  price: 45000,
  cap: 8000,
  incLos: 3,
  actLos: 4,
  ot: 31000,
  cons: 10500,
  imp: 12000,
  excl: "implants, blood_bank",
};

/** Builds the IPD package variance API payload from the form state. */
function buildVariancePayload(pkg: PackageFormState) {
  return {
    spec: {
      package_price: String(pkg.price),
      included_room_category: "semi_private",
      included_los_days: pkg.incLos,
      included_consumables_cap: String(pkg.cap),
      excluded_groups: pkg.excl
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    },
    posted_lines: [
      { code: "OT-SURG", charge_group: "surgery", amount: String(pkg.ot), is_consumable: false },
      {
        code: "CONS-OT",
        charge_group: "consumables",
        amount: String(pkg.cons),
        is_consumable: true,
      },
      { code: "IMP-01", charge_group: "implants", amount: String(pkg.imp), is_consumable: false },
    ],
    actual_los_days: pkg.actLos,
  };
}

/** Numeric inputs grid for package price, caps, LOS, and posted costs. */
function PackageVarianceFields({
  pkg,
  onChangeNum,
  onChangeExcl,
}: {
  pkg: PackageFormState;
  onChangeNum: (k: Exclude<keyof PackageFormState, "excl">) => (v: string | number) => void;
  onChangeExcl: (v: string) => void;
}) {
  return (
    <>
      <Group grow>
        <NumberInput
          label="Package price"
          min={0}
          value={pkg.price}
          onChange={onChangeNum("price")}
        />
        <NumberInput
          label="Consumables cap"
          min={0}
          value={pkg.cap}
          onChange={onChangeNum("cap")}
        />
      </Group>
      <Group grow>
        <NumberInput
          label="Included LOS (d)"
          min={1}
          value={pkg.incLos}
          onChange={onChangeNum("incLos")}
        />
        <NumberInput
          label="Actual LOS (d)"
          min={1}
          value={pkg.actLos}
          onChange={onChangeNum("actLos")}
        />
      </Group>
      <Group grow>
        <NumberInput label="OT & bed cost" min={0} value={pkg.ot} onChange={onChangeNum("ot")} />
        <NumberInput label="Consumables" min={0} value={pkg.cons} onChange={onChangeNum("cons")} />
        <NumberInput label="Implant cost" min={0} value={pkg.imp} onChange={onChangeNum("imp")} />
      </Group>
      <TextInput
        label="Excluded charge groups"
        value={pkg.excl}
        onChange={(e) => onChangeExcl(e.currentTarget.value)}
      />
    </>
  );
}

/** Inner form for IPD surgical/maternity package variance evaluation (MB-280). */
function PackageVarianceBody() {
  const [pkg, setPkg] = useState<PackageFormState>(DEFAULT_PKG);
  /** Returns an input change handler that updates one numeric field in `pkg`. */
  const setNum = (k: Exclude<keyof PackageFormState, "excl">) => (v: string | number) =>
    setPkg((prev) => ({ ...prev, [k]: Number(v) || 0 }));
  const mutation = useMutation({
    mutationFn: () => billingApi.evaluatePackageVariance(buildVariancePayload(pkg)),
  });

  return (
    <Stack gap="sm">
      <PackageVarianceFields
        pkg={pkg}
        onChangeNum={setNum}
        onChangeExcl={(excl) => setPkg((p) => ({ ...p, excl }))}
      />
      <Group justify="flex-end">
        <Button
          tone="primary"
          size="xs"
          leftSection={<IconScale size={16} />}
          loading={mutation.isPending}
          onClick={() => mutation.mutate()}
        >
          Evaluate variance
        </Button>
      </Group>
      {mutation.data && <VarianceSummary report={mutation.data} />}
    </Stack>
  );
}

/** Button + modal launcher for IPD package variance evaluation (MB-280). */
export function PackageVarianceButton() {
  const [opened, { open, close }] = useDisclosure(false);
  return (
    <>
      <Button tone="secondary" size="xs" leftSection={<IconScale size={16} />} onClick={open}>
        Package Variance Check
      </Button>
      <Modal opened={opened} onClose={close} title="IPD package variance & margin check" size="md">
        <PackageVarianceBody />
      </Modal>
    </>
  );
}
