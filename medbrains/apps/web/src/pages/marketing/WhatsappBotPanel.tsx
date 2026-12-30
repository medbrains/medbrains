import { Group, NumberInput, Stack, Switch, Text, TextInput } from "@mantine/core";
import { marketingApi } from "@medbrains/api/modules/marketing";
import { IconBrandWhatsapp } from "@tabler/icons-react";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, Badge, Button, Card } from "@/components/ui";

/**
 * WhatsApp conversational bot & post-visit review router preview (MB-279).
 * Tests DPDP opt-out handling, OPD/queue/lab/UPI intents, and 4-5 star Google
 * Review vs 1-3 star Floor Manager service recovery routing.
 */
export function WhatsappBotPanel() {
  const [messageText, setMessageText] = useState("5");
  const [hospitalName, setHospitalName] = useState("MedBrains Hospital");
  const [googleReviewUrl, setGoogleReviewUrl] = useState("https://g.page/r/hospital-review");
  const [ratingStars, setRatingStars] = useState<number | string>("");
  const [dpdpConsent, setDpdpConsent] = useState(true);

  const evalMutation = useMutation({
    mutationFn: () =>
      marketingApi.evaluateWhatsappBot({
        message_text: messageText,
        dpdp_consent_active: dpdpConsent,
        hospital_name: hospitalName,
        google_review_url: googleReviewUrl.trim() || null,
        rating_stars: typeof ratingStars === "number" ? ratingStars : null,
      }),
  });

  const result = evalMutation.data;

  return (
    <Card>
      <Stack gap="sm">
        <Group justify="space-between">
          <Stack gap={2}>
            <Text fw={600} size="sm">
              WhatsApp self-service bot &amp; review router
            </Text>
            <Text size="xs" c="dimmed">
              Routes 4–5 star ratings to Google Reviews and 1–3 star ratings to Floor Manager
              recovery while honouring DPDP STOP opt-outs.
            </Text>
          </Stack>
          <Badge tone="info">DPDP gated</Badge>
        </Group>

        <Group grow>
          <TextInput
            label="Hospital name"
            value={hospitalName}
            onChange={(e) => setHospitalName(e.currentTarget.value)}
          />
          <TextInput
            label="Google Review URL"
            value={googleReviewUrl}
            onChange={(e) => setGoogleReviewUrl(e.currentTarget.value)}
          />
        </Group>

        <Group grow align="end">
          <TextInput
            label="Simulated WhatsApp reply"
            placeholder="BOOK, QUEUE, LAB, PAY, STOP, or 1-5"
            value={messageText}
            onChange={(e) => setMessageText(e.currentTarget.value)}
          />
          <NumberInput
            label="Star rating (1-5)"
            min={1}
            max={5}
            value={ratingStars}
            onChange={setRatingStars}
          />
          <Switch
            label="DPDP consent"
            checked={dpdpConsent}
            onChange={(e) => setDpdpConsent(e.currentTarget.checked)}
            mb="xs"
          />
        </Group>

        <Group justify="flex-end">
          <Button
            tone="primary"
            size="xs"
            leftSection={<IconBrandWhatsapp size={16} />}
            loading={evalMutation.isPending}
            onClick={() => evalMutation.mutate()}
          >
            Test bot routing
          </Button>
        </Group>

        {result && (
          <Alert
            tone={
              result.escalate_to_floor_manager
                ? "warning"
                : result.stop_outbound_messaging
                  ? "danger"
                  : "success"
            }
            title={`Intent: ${result.intent}${result.review_action ? ` • ${result.review_action}` : ""}`}
          >
            {result.reply_text}
          </Alert>
        )}
      </Stack>
    </Card>
  );
}
