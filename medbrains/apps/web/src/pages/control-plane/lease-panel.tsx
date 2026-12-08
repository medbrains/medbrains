/** Post-quantum hybrid `.mblease` v2 offline verifier panel (CP-1d). */
import { zodResolver } from "@hookform/resolvers/zod";
import { Group, SimpleGrid, Stack, Text, Title } from "@mantine/core";
import type { LeaseVerifyResponse, SignedLease } from "@medbrains/api/modules/control-plane";
import {
  type ControlPlaneLeaseVerifyFormValues,
  controlPlaneLeaseVerifySchema,
} from "@medbrains/schemas";
import { useHasPermission } from "@medbrains/stores";
import { P } from "@medbrains/types";
import { IconShieldCheck } from "@tabler/icons-react";
import { useState } from "react";
import { type Control, Controller, type FieldErrors, useForm } from "react-hook-form";
import { Alert, Badge, Button, Card, Input, NumberField, TextArea } from "@/components/ui";
import { useVerifyLeaseMutation } from "./control-plane.queries";

/** Type guard narrowing unknown JSON values to plain key-value records. */
function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Validates a JSON string into a typed `SignedLease` envelope without type assertions. */
function parseLeaseJson(raw: string): SignedLease | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || !isRecord(parsed.payload) || !isRecord(parsed.signatures)) {
      return null;
    }
    const sig = parsed.signatures;
    if (
      typeof sig.sig_alg !== "string" ||
      typeof sig.key_ver !== "number" ||
      typeof sig.ed25519_b64 !== "string" ||
      typeof sig.ml_dsa_65_b64 !== "string"
    ) {
      return null;
    }
    return {
      payload: Object.fromEntries(Object.entries(parsed.payload)),
      signatures: {
        sig_alg: sig.sig_alg,
        key_ver: sig.key_ver,
        ed25519_b64: sig.ed25519_b64,
        ml_dsa_65_b64: sig.ml_dsa_65_b64,
      },
    };
  } catch {
    return null;
  }
}

const LEASE_NUMBERS = [
  { name: "key_ver", label: "Key version", min: 1 },
  { name: "min_lease_seq", label: "Min lease sequence", min: 0 },
  { name: "min_revocation_epoch", label: "Min revocation epoch", min: 0 },
] as const;

/** Renders the signed `.mblease` JSON input, hybrid public keys, and watermark fields. */
function LeaseFormFields({
  control,
  errors,
  maxObservedUnix,
  onMaxObservedUnixChange,
}: {
  control: Control<ControlPlaneLeaseVerifyFormValues>;
  errors: FieldErrors<ControlPlaneLeaseVerifyFormValues>;
  maxObservedUnix: number;
  onMaxObservedUnixChange: (val: number) => void;
}) {
  return (
    <Stack gap="sm">
      <Controller
        name="lease_json"
        control={control}
        render={({ field }) => (
          <TextArea
            label="Signed .mblease JSON"
            placeholder='{"payload": {...}, "signatures": {...}}'
            minRows={5}
            error={errors.lease_json?.message}
            {...field}
          />
        )}
      />
      <Controller
        name="ed25519_pub_b64"
        control={control}
        render={({ field }) => (
          <Input
            label="Ed25519 public key (base64)"
            error={errors.ed25519_pub_b64?.message}
            {...field}
          />
        )}
      />
      <Controller
        name="ml_dsa_65_pub_b64"
        control={control}
        render={({ field }) => (
          <Input
            label="ML-DSA-65 public key (base64)"
            error={errors.ml_dsa_65_pub_b64?.message}
            {...field}
          />
        )}
      />
      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
        {LEASE_NUMBERS.map(({ name, label, min }) => (
          <Controller
            key={name}
            name={name}
            control={control}
            render={({ field }) => (
              <NumberField
                label={label}
                min={min}
                value={Number.isNaN(field.value) ? "" : field.value}
                onChange={(v) => field.onChange(v === "" ? Number.NaN : Number(v))}
                error={errors[name]?.message}
              />
            )}
          />
        ))}
        <NumberField
          label="Max observed unix (anti-rollback)"
          min={0}
          value={Number.isNaN(maxObservedUnix) ? "" : maxObservedUnix}
          onChange={(v) => onMaxObservedUnixChange(v === "" ? 0 : Math.max(0, Number(v)))}
        />
      </SimpleGrid>
    </Stack>
  );
}

/** Displays verified hybrid `.mblease` status, sequence watermark, epoch, and brick count. */
function LeaseResultCard({ result }: { result: LeaseVerifyResponse | null }) {
  return (
    <Card padding="md" withBorder data-testid="control-plane-lease-result">
      <Stack gap="sm">
        <Title order={4}>Verification outcome</Title>
        {!result ? (
          <Text size="sm" c="dimmed">
            Submit a signed `.mblease` v2 envelope to verify both classical Ed25519 and FIPS 204
            ML-DSA-65 signatures against anti-rollback watermarks.
          </Text>
        ) : (
          <Group gap="xs">
            <Badge
              tone={
                result.status.state === "active"
                  ? "success"
                  : result.status.state === "grace"
                    ? "warning"
                    : "danger"
              }
            >
              {result.status.state}
            </Badge>
            <Badge tone="neutral">seq {result.lease_seq}</Badge>
            <Badge tone="neutral">epoch {result.revocation_epoch}</Badge>
            <Badge tone="info">{result.brick_count} bricks</Badge>
          </Group>
        )}
      </Stack>
    </Card>
  );
}

/** Inspects and verifies hybrid Ed25519 + ML-DSA-65 `.mblease` envelopes and watermarks. */
export function LeasePanel() {
  const canVerify = useHasPermission(P.CONTROL_PLANE.LEASE_VERIFY);
  const verifyMutation = useVerifyLeaseMutation();
  const [result, setResult] = useState<LeaseVerifyResponse | null>(null);
  const [maxObservedUnix, setMaxObservedUnix] = useState(0);
  const {
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<ControlPlaneLeaseVerifyFormValues>({
    resolver: zodResolver(controlPlaneLeaseVerifySchema),
    defaultValues: {
      lease_json: "",
      key_ver: 1,
      ed25519_pub_b64: "",
      ml_dsa_65_pub_b64: "",
      min_lease_seq: 0,
      min_revocation_epoch: 0,
    },
  });

  const submitVerify = handleSubmit((values) => {
    setResult(null);
    const signedLease = parseLeaseJson(values.lease_json);
    if (!signedLease) {
      setError("lease_json", { message: "Signed lease must be valid JSON" });
      return;
    }
    verifyMutation.mutate(
      {
        signed_lease: signedLease,
        key_ver: values.key_ver,
        ed25519_pub_b64: values.ed25519_pub_b64,
        ml_dsa_65_pub_b64: values.ml_dsa_65_pub_b64,
        watermark: {
          min_lease_seq: values.min_lease_seq,
          min_revocation_epoch: values.min_revocation_epoch,
          max_observed_unix: maxObservedUnix,
        },
      },
      { onSuccess: (res) => setResult(res), onError: () => setResult(null) },
    );
  });

  return (
    <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
      <Card padding="md" withBorder>
        <form onSubmit={(e) => void submitVerify(e)}>
          <Stack gap="sm">
            <Group gap="xs">
              <IconShieldCheck size={20} />
              <Title order={4}>Post-quantum .mblease verifier</Title>
            </Group>
            <LeaseFormFields
              control={control}
              errors={errors}
              maxObservedUnix={maxObservedUnix}
              onMaxObservedUnixChange={setMaxObservedUnix}
            />
            {verifyMutation.isError && (
              <Alert tone="danger" title="Lease verification refused">
                {verifyMutation.error instanceof Error
                  ? verifyMutation.error.message
                  : "Signature or watermark check failed."}
              </Alert>
            )}
            <Group justify="flex-end">
              <Button
                type="submit"
                tone="primary"
                loading={verifyMutation.isPending}
                disabled={!canVerify}
              >
                Verify hybrid signatures
              </Button>
            </Group>
          </Stack>
        </form>
      </Card>
      <LeaseResultCard result={result} />
    </SimpleGrid>
  );
}
