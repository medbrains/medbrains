import { Group, SegmentedControl, Stack, Switch, Text, TextInput } from "@mantine/core";
import {
  IconAward,
  IconBuildingHospital,
  IconSparkles,
  IconUser,
  IconVideo,
} from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { Alert, Badge, Button, Card } from "@/components/ui";
import {
  type AiBookingSuggestion,
  analyzePatientIntent,
  type EasyBookOptions,
  estimateHealthPoints,
  parseBookingChannel,
  parseSlotPeriod,
  parseVisitMode,
} from "./easybook-ai-guide";

interface EasyBookAdvancedPanelProps {
  options: EasyBookOptions;
  onChange: (next: EasyBookOptions) => void;
  onApplyDepartmentHint?: (departmentName: string) => void;
}

interface AiGuideSectionProps {
  symptomQuery: string;
  onQueryChange: (next: string) => void;
  suggestion: AiBookingSuggestion | null;
  onApplySuggestion: (suggestion: AiBookingSuggestion) => void;
}

/**
 * Renders the non-diagnostic AI symptom & goal input plus emergency or specialty guidance.
 */
function EasyBookAiGuideSection({
  symptomQuery,
  onQueryChange,
  suggestion,
  onApplySuggestion,
}: AiGuideSectionProps) {
  return (
    <Stack gap="xs">
      <TextInput
        label="AI Health & Specialty Navigator (optional)"
        description="Type symptoms or goal (e.g. knee pain, HbA1c review, annual checkup) for department & telehealth suggestions."
        placeholder="What brings you in today?"
        leftSection={<IconSparkles size={16} aria-hidden="true" />}
        value={symptomQuery}
        onChange={(e) => onQueryChange(e.currentTarget.value)}
      />
      {suggestion && (
        <Alert
          tone={suggestion.isEmergency ? "danger" : "info"}
          title={
            suggestion.isEmergency
              ? "Urgent Emergency Warning — Call 108 / Go to ER"
              : `AI Suggestion: ${suggestion.suggestedDepartment}`
          }
        >
          <Stack gap="xs" align="flex-start">
            <Text size="xs">{suggestion.summary}</Text>
            {suggestion.wellnessTips.map((tip) => (
              <Text key={tip} size="xs">
                • {tip}
              </Text>
            ))}
            {!suggestion.isEmergency && (
              <Button size="xs" tone="secondary" onClick={() => onApplySuggestion(suggestion)}>
                Use {suggestion.suggestedDepartment} &amp;{" "}
                {suggestion.recommendedMode === "telehealth"
                  ? "Telehealth Video"
                  : "Recommended Mode"}
              </Button>
            )}
          </Stack>
        </Alert>
      )}
    </Stack>
  );
}

/**
 * Renders B2B corporate/clinic coordination fields or B2C ABHA/family booking controls.
 */
function EasyBookChannelFields({
  options,
  onPatch,
}: {
  options: EasyBookOptions;
  onPatch: (partial: Partial<EasyBookOptions>) => void;
}) {
  if (options.channel === "b2b") {
    return (
      <Stack gap="xs">
        <TextInput
          label="Organization / Referring Clinic Name"
          placeholder="e.g. Apex Textiles HR or City Care Clinic"
          value={options.organizationName}
          onChange={(e) => onPatch({ organizationName: e.currentTarget.value })}
        />
        <TextInput
          label="Corporate Tariff / Care-Coordination Code (optional)"
          placeholder="e.g. CORP-ANNUAL-2026"
          value={options.corporateOrReferralCode}
          onChange={(e) => onPatch({ corporateOrReferralCode: e.currentTarget.value })}
        />
      </Stack>
    );
  }
  return (
    <Stack gap="xs">
      <TextInput
        label="ABHA ID or Cashless TPA Name (optional)"
        description="Linking ABHA adds +15 Health Points, redeemable only on preventive wellness packages."
        placeholder="14-digit ABHA or insurer name"
        value={options.abhaOrInsuranceTag}
        onChange={(e) => onPatch({ abhaOrInsuranceTag: e.currentTarget.value })}
      />
      <Switch
        label="Booking for a family member (parent / child)"
        checked={options.bookingForFamily}
        onChange={(e) => onPatch({ bookingForFamily: e.currentTarget.checked })}
      />
    </Stack>
  );
}

/**
 * Standalone B2C + B2B EasyBook options panel with non-diagnostic AI specialty/telehealth
 * guidance, preventive Health Points indicator, and slot time-of-day filter.
 */
export function EasyBookAdvancedPanel({
  options,
  onChange,
  onApplyDepartmentHint,
}: EasyBookAdvancedPanelProps) {
  const [symptomQuery, setSymptomQuery] = useState("");
  const hasAbha = options.abhaOrInsuranceTag.trim().length > 0;
  const suggestion = useMemo(
    () => analyzePatientIntent(symptomQuery, hasAbha),
    [symptomQuery, hasAbha],
  );
  const points = estimateHealthPoints(options.visitMode, hasAbha);

  /** Merges updated EasyBook options into parent state. */
  const patch = (partial: Partial<EasyBookOptions>) => onChange({ ...options, ...partial });

  return (
    <Card w="100%">
      <Stack gap="sm">
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Group gap={6}>
            {options.channel === "b2b" ? (
              <IconBuildingHospital size={16} aria-hidden="true" />
            ) : (
              <IconUser size={16} aria-hidden="true" />
            )}
            <Text size="sm" fw={600}>
              EasyBook Mode &amp; AI Health Guide
            </Text>
          </Group>
          <Badge tone="accent" leftSection={<IconAward size={16} aria-hidden="true" />}>
            +{points} Health Points
          </Badge>
        </Group>

        <SegmentedControl
          fullWidth
          aria-label="Booking channel"
          value={options.channel}
          onChange={(val) => patch({ channel: parseBookingChannel(val) })}
          data={[
            { label: "Patient / Family (B2C)", value: "b2c" },
            { label: "Corporate / Clinic Desk (B2B)", value: "b2b" },
          ]}
        />

        <EasyBookAiGuideSection
          symptomQuery={symptomQuery}
          onQueryChange={setSymptomQuery}
          suggestion={suggestion}
          onApplySuggestion={(next) => {
            patch({ visitMode: next.recommendedMode });
            onApplyDepartmentHint?.(next.suggestedDepartment);
          }}
        />

        <SegmentedControl
          fullWidth
          aria-label="Visit mode"
          value={options.visitMode}
          onChange={(val) => patch({ visitMode: parseVisitMode(val) })}
          data={[
            { label: "In-Person", value: "in_person" },
            { label: "Telehealth", value: "telehealth" },
            { label: "Checkup", value: "preventive" },
            { label: "Home Lab", value: "lab_home" },
          ]}
        />

        <SegmentedControl
          fullWidth
          size="xs"
          aria-label="Preferred time of day"
          value={options.slotPeriod}
          onChange={(val) => patch({ slotPeriod: parseSlotPeriod(val) })}
          data={[
            { label: "Any time", value: "all" },
            { label: "Morning", value: "morning" },
            { label: "Afternoon", value: "afternoon" },
            { label: "Evening", value: "evening" },
          ]}
        />

        {options.visitMode === "telehealth" && (
          <Group gap={6}>
            <IconVideo size={16} aria-hidden="true" />
            <Text size="xs" c="var(--mb-text-secondary)">
              Telehealth Video link is generated inside HIMS and sent to your mobile before the
              slot.
            </Text>
          </Group>
        )}

        <EasyBookChannelFields options={options} onPatch={patch} />
      </Stack>
    </Card>
  );
}
