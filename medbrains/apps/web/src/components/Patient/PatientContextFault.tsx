import { Alert, Button } from "@/components/ui";

/**
 * What the patient banner shows when its read failed. An empty banner reads as
 * "no allergies, no MLC, nothing owed", so a fault says it is one (rule 6).
 */
export function PatientContextFault(props: { variant: string; onRetry: () => void }) {
  const advice = props.variant === "clinical" ? ". Check allergies before prescribing" : "";
  return (
    <Alert tone="danger" title={`Patient alerts couldn't load${advice}`} mb="sm" flex="none">
      <Button tone="secondary" size="xs" onClick={props.onRetry}>
        Try again
      </Button>
    </Alert>
  );
}
