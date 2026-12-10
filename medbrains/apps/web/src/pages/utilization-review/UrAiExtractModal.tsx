import { Group, Stack, Text } from "@mantine/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  AiLabel,
  AiOrb,
  AiThinkingLoader,
  Badge,
  Button,
  Card,
  Modal,
  toast,
} from "@/components/ui";
import { type AiUrExtraction, aiClinicalService } from "@/services/ai.service";
import { utilizationReviewService } from "@/services/utilizationReview.service";

interface Props {
  reviewId: string | null;
  onClose: () => void;
}

/**
 * Utilization Review AI clinical-necessity extraction modal.
 * Draft-only: nurse reviews severity/intensity factors & clinical summary
 * and explicitly clicks "Apply to review" before saving.
 */
export function UrAiExtractModal({ reviewId, onClose }: Props) {
  const queryClient = useQueryClient();
  const [result, setResult] = useState<AiUrExtraction | null>(null);

  const extractMut = useMutation({
    mutationFn: (id: string) => aiClinicalService.extractUrReview(id),
    onSuccess: (res) => setResult(res),
    onError: (err: Error) => toast.error(err.message, { title: "AI extraction failed" }),
  });

  const applyMut = useMutation({
    mutationFn: (args: { id: string; summary: string }) =>
      utilizationReviewService.updateReview(args.id, {
        clinical_summary: args.summary,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["ur-reviews"] });
      toast.success("Clinical summary applied to utilization review", { title: "Updated" });
      onClose();
    },
    onError: (err: Error) => toast.error(err.message, { title: "Could not apply summary" }),
  });

  useEffect(() => {
    if (!reviewId) {
      setResult(null);
      return;
    }
    setResult(null);
    extractMut.mutate(reviewId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewId]);

  return (
    <Modal opened={!!reviewId} onClose={onClose} title="AI Clinical Necessity Extract" size="md">
      <Stack gap="md">
        <Group gap="xs">
          <AiOrb variant="glass" size={20} state={extractMut.isPending ? "thinking" : "done"} />
          <AiLabel />
          <Text size="xs" c="dimmed">
            Extracted from redacted inpatient notes, MAR &amp; labs — verify before applying.
          </Text>
        </Group>

        {extractMut.isPending && (
          <AiThinkingLoader
            variant="glass"
            size={22}
            label="Extracting severity of illness & intensity of service…"
          />
        )}

        {result && !extractMut.isPending && (
          <Stack gap="sm">
            <Group gap="xs">
              <Text size="xs" fw={700} c="dimmed" tt="uppercase">
                Recommended action
              </Text>
              <Badge tone="primary" size="sm">
                {result.recommended_action.replace(/_/g, " ")}
              </Badge>
            </Group>

            <Card withBorder padding="sm">
              <Text size="xs" fw={700} c="dimmed" mb={4}>
                Clinical justification draft
              </Text>
              <Text size="sm">{result.clinical_summary || "No clinical summary extracted."}</Text>
            </Card>

            {result.severity_factors.length > 0 && (
              <Stack gap={4}>
                <Text size="xs" fw={700} c="dimmed">
                  Severity of illness factors
                </Text>
                <Group gap="xs" wrap="wrap">
                  {result.severity_factors.map((f) => (
                    <Badge key={f} tone="warning" size="xs">
                      {f}
                    </Badge>
                  ))}
                </Group>
              </Stack>
            )}

            {result.intensity_factors.length > 0 && (
              <Stack gap={4}>
                <Text size="xs" fw={700} c="dimmed">
                  Intensity of service factors
                </Text>
                <Group gap="xs" wrap="wrap">
                  {result.intensity_factors.map((f) => (
                    <Badge key={f} tone="info" size="xs">
                      {f}
                    </Badge>
                  ))}
                </Group>
              </Stack>
            )}

            <Group justify="flex-end" gap="xs">
              <Button tone="secondary" size="xs" onClick={onClose}>
                Close
              </Button>
              {reviewId && result.clinical_summary && (
                <Button
                  tone="primary"
                  size="xs"
                  loading={applyMut.isPending}
                  onClick={() =>
                    applyMut.mutate({
                      id: reviewId,
                      summary: result.clinical_summary,
                    })
                  }
                >
                  Apply to review
                </Button>
              )}
            </Group>
          </Stack>
        )}
      </Stack>
    </Modal>
  );
}
