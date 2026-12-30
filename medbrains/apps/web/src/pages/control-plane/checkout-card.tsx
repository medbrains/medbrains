/** Zero-friction subscription payment & activation card for calculated quotes (CP-2b.3). */
import { Code, Group, Stack, Text, Title } from "@mantine/core";
import type { PricingQuote } from "@medbrains/api/modules/control-plane";
import { useHasPermission } from "@medbrains/stores";
import { P, type UpiQrResponse } from "@medbrains/types";
import {
  IconCheck,
  IconCopy,
  IconCreditCard,
  IconExternalLink,
  IconQrcode,
} from "@tabler/icons-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { UpiQrCode } from "@/components/UpiQrCode";
import { Alert, Badge, Button, Card, Image } from "@/components/ui";
import { useGenerateQuoteUpiQrMutation, usePaymentProvidersQuery } from "./checkout.queries";
import { formatMinor } from "./pricing-catalog";

/** Returns a stable fingerprint so stale UPI QRs never display after a new quote is calculated. */
function quoteFingerprint(quote: PricingQuote): string {
  return `${quote.billing_cycle}:${quote.currency_code}:${quote.minor_unit_exponent}:${quote.total_minor}:${quote.items.length}`;
}

/** Formats a plain-text pro-forma commercial summary suitable for PO, wire, or approval emails. */
export function buildProFormaSummary(quote: PricingQuote): string {
  /** Formats minor units in the quote's currency. */
  const fmt = (minor: number) => formatMinor(minor, quote.minor_unit_exponent, quote.currency_code);
  const lines = [
    `MedBrains Commercial Pro-Forma (${quote.billing_cycle})`,
    ...quote.items.map((i) => `- [${i.axis}] ${i.code}: ${fmt(i.amount_minor)}`),
    `Discount: ${fmt(quote.discount_minor)}`,
    ...quote.tax_lines.map(
      (t) => `${t.label} (${(t.rate_bps / 100).toFixed(2)}%): ${fmt(t.amount_minor)}`,
    ),
    `Total payable: ${fmt(quote.total_minor)}`,
  ];
  return lines.join("\n");
}

/** Checks whether a provider-returned QR image URL uses a safe displayable scheme. */
function isSafeImageUrl(url: string | null): url is string {
  return Boolean(url && (url.startsWith("https://") || url.startsWith("data:image/")));
}

/** Renders the live/VPA UPI QR preview, VPA, reference ID, and any provider fallback note. */
function UpiQrPreview({ qr }: { qr: UpiQrResponse }) {
  return (
    <Card padding="sm" withBorder data-testid="control-plane-upi-qr">
      <Stack gap="xs">
        <Group justify="space-between">
          <Text size="sm" fw={600}>
            Scan UPI QR to pay
          </Text>
          <Badge tone="success">{qr.source}</Badge>
        </Group>
        {isSafeImageUrl(qr.image_url) ? (
          <Image src={qr.image_url} alt="UPI payment QR code" w={160} h={160} fit="contain" />
        ) : (
          qr.upi_uri && <UpiQrCode value={qr.upi_uri} />
        )}
        {qr.vpa && (
          <Text size="xs" c="dimmed">
            VPA: <Code>{qr.vpa}</Code>
          </Text>
        )}
        <Text size="xs" c="dimmed">
          Ref: <Code>{qr.transaction_ref}</Code>
        </Text>
        {isSafeImageUrl(qr.image_url) && qr.upi_uri && (
          <Text size="xs" c="dimmed" style={{ wordBreak: "break-all" }}>
            URI: <Code>{qr.upi_uri}</Code>
          </Text>
        )}
        {qr.fallback_reason && (
          <Alert tone="warning" title="Fallback UPI rail used">
            {qr.fallback_reason}
          </Alert>
        )}
      </Stack>
    </Card>
  );
}

/** Renders instant UPI QR, pro-forma copy, and gateway settings action buttons. */
function CheckoutActionRow({
  isInr,
  canPay,
  hasPositiveTotal,
  qrPending,
  isCopied,
  onGenerateQr,
  onCopy,
  onOpenSettings,
}: {
  isInr: boolean;
  canPay: boolean;
  hasPositiveTotal: boolean;
  qrPending: boolean;
  isCopied: boolean;
  onGenerateQr: () => void;
  onCopy: () => void;
  onOpenSettings: () => void;
}) {
  return (
    <Group gap="xs" wrap="wrap">
      {isInr && (
        <Button
          tone="primary"
          leftSection={<IconQrcode size={16} />}
          loading={qrPending}
          disabled={!canPay || !hasPositiveTotal}
          onClick={onGenerateQr}
        >
          Generate instant UPI QR
        </Button>
      )}
      <Button
        tone={isInr ? "secondary" : "primary"}
        leftSection={isCopied ? <IconCheck size={16} /> : <IconCopy size={16} />}
        onClick={onCopy}
      >
        {isCopied ? "Pro-forma copied" : "Copy pro-forma quote"}
      </Button>
      <Button tone="ghost" rightSection={<IconExternalLink size={16} />} onClick={onOpenSettings}>
        Payment gateways
      </Button>
    </Group>
  );
}

/** Smooth payment rail status, instant INR UPI QR checkout, and global pro-forma export. */
export function CheckoutActivationCard({ quote }: { quote: PricingQuote }) {
  const navigate = useNavigate();
  const canPay = useHasPermission(P.BILLING.PAYMENTS.CREATE);
  const providersQuery = usePaymentProvidersQuery(canPay);
  const qrMutation = useGenerateQuoteUpiQrMutation();
  const [qrState, setQrState] = useState<{ key: string; qr: UpiQrResponse } | null>(null);
  const [qrErr, setQrErr] = useState<{ key: string; msg: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [copyErr, setCopyErr] = useState<{ key: string; msg: string } | null>(null);

  const key = quoteFingerprint(quote);
  const activeQr = qrState?.key === key ? qrState.qr : null;
  const activeQrErr = qrErr?.key === key ? qrErr.msg : null;
  const activeCopyErr = copyErr?.key === key ? copyErr.msg : null;
  const isInr = quote.currency_code.toUpperCase() === "INR";
  const activeProvider = providersQuery.data?.active_provider;

  /** Generates a live provider UPI QR for the current INR quote total. */
  const handleGenerateQr = () => {
    const reqKey = key;
    setQrErr(null);
    qrMutation.mutate(
      {
        amount: quote.total_minor / 10 ** quote.minor_unit_exponent,
        description: `MedBrains subscription (${quote.billing_cycle})`,
        live: true,
      },
      {
        onSuccess: (qr) => setQrState({ key: reqKey, qr }),
        onError: (err) =>
          setQrErr({
            key: reqKey,
            msg: err instanceof Error ? err.message : "Retry QR generation.",
          }),
      },
    );
  };

  /** Copies the itemized pro-forma quote summary to the system clipboard. */
  const handleCopySummary = async () => {
    const reqKey = key;
    setCopyErr(null);
    try {
      await navigator.clipboard.writeText(buildProFormaSummary(quote));
      setCopiedKey(reqKey);
    } catch {
      setCopyErr({ key: reqKey, msg: "Clipboard access blocked by browser." });
    }
  };

  return (
    <Card padding="md" withBorder data-testid="control-plane-checkout">
      <Stack gap="sm">
        <Group justify="space-between" wrap="wrap">
          <Group gap="xs">
            <IconCreditCard size={20} />
            <Title order={4}>Zero-friction checkout & activation</Title>
          </Group>
          <Badge tone={activeProvider ? "success" : "neutral"}>
            {activeProvider ? `Active rail: ${activeProvider}` : "Pro-forma / wire ready"}
          </Badge>
        </Group>
        <Text size="xs" c="dimmed">
          Pay instantly via your configured gateway (UPI QR, cards, links) or share the itemized
          pro-forma summary for purchase orders and bank wires.
        </Text>
        <CheckoutActionRow
          isInr={isInr}
          canPay={canPay}
          hasPositiveTotal={quote.total_minor > 0}
          qrPending={qrMutation.isPending}
          isCopied={copiedKey === key}
          onGenerateQr={handleGenerateQr}
          onCopy={() => void handleCopySummary()}
          onOpenSettings={() => navigate("/admin/settings#online-payments")}
        />
        {activeQrErr && (
          <Alert tone="danger" title="UPI QR generation failed">
            {activeQrErr}
          </Alert>
        )}
        {activeCopyErr && (
          <Alert tone="warning" title="Could not copy">
            {activeCopyErr}
          </Alert>
        )}
        {activeQr && <UpiQrPreview qr={activeQr} />}
      </Stack>
    </Card>
  );
}
