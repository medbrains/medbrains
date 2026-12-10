import { Group, NumberInput, Stack } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconShieldCheck } from "@tabler/icons-react";
import { useState } from "react";
import { Alert, Button, Modal } from "@/components/ui";

/** Evaluates blood-bank/vaccine 2–8°C cold-chain excursion & AMC SLA penalty (MB-271). */
export function evaluateColdChainAndSla(
  tempC: number,
  minutes: number,
  acv: number,
  guaranteedPct: number,
  actualPct: number,
) {
  const outOfRange = tempC < 2 || tempC > 8;
  const quarantine = outOfRange && (minutes >= 30 || tempC <= 0 || tempC >= 12);
  const shortfall = Math.max(0, guaranteedPct - actualPct);
  const penaltyPct = Math.min(25, shortfall * 2);
  const slaPenalty = Math.round(acv * (penaltyPct / 100));
  return { outOfRange, quarantine, slaPenalty };
}

/** Modal content for BME cold-chain quarantine & AMC SLA penalty calculator. */
function SafetyComplianceBody() {
  const [tempC, setTempC] = useState(5.2);
  const [minutes, setMinutes] = useState(10);
  const [acv, setAcv] = useState(200000);
  const [guaranteed, setGuaranteed] = useState(98);
  const [actual, setActual] = useState(95);

  const res = evaluateColdChainAndSla(tempC, minutes, acv, guaranteed, actual);

  return (
    <Stack gap="sm">
      <Group grow>
        <NumberInput
          label="Cold-chain temp (°C)"
          decimalScale={1}
          value={tempC}
          onChange={(v) => setTempC(Number(v) || 0)}
        />
        <NumberInput
          label="Excursion duration (min)"
          min={0}
          value={minutes}
          onChange={(v) => setMinutes(Number(v) || 0)}
        />
      </Group>
      <Alert
        tone={res.quarantine ? "danger" : res.outOfRange ? "warning" : "success"}
        title={
          res.quarantine
            ? "Auto-quarantine stock immediately"
            : res.outOfRange
              ? "Brief excursion — monitor closely"
              : "Cold-chain within 2–8°C safe band"
        }
      >
        Blood-bank and vaccine storage requires 2.0°C–8.0°C continuous compliance.
      </Alert>
      <Group grow>
        <NumberInput
          label="AMC / CMC annual value"
          min={0}
          value={acv}
          onChange={(v) => setAcv(Number(v) || 0)}
        />
        <NumberInput
          label="Guaranteed uptime %"
          min={0}
          max={100}
          value={guaranteed}
          onChange={(v) => setGuaranteed(Number(v) || 0)}
        />
        <NumberInput
          label="Actual uptime %"
          min={0}
          max={100}
          value={actual}
          onChange={(v) => setActual(Number(v) || 0)}
        />
      </Group>
      <Alert
        tone={res.slaPenalty > 0 ? "warning" : "info"}
        title={`Vendor SLA penalty: ${res.slaPenalty}`}
      >
        Computed at 2% per uptime percentage point shortfall (capped at 25% of annual contract).
      </Alert>
    </Stack>
  );
}

/** Button + modal launcher for BME Cold-Chain & AMC SLA safety checks (MB-271). */
export function SafetyComplianceButton() {
  const [opened, { open, close }] = useDisclosure(false);
  return (
    <>
      <Button tone="secondary" size="xs" leftSection={<IconShieldCheck size={14} />} onClick={open}>
        Cold-Chain &amp; SLA Check
      </Button>
      <Modal
        opened={opened}
        onClose={close}
        title="BME Cold-Chain Quarantine & AMC SLA Check"
        size="md"
      >
        <SafetyComplianceBody />
      </Modal>
    </>
  );
}
