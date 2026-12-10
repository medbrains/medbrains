import { AiThinkingLoader } from "@/components/ui";

/**
 * Shown while the assistant works on a turn: the animated orbital `AiOrb`,
 * shimmering status text, and neural waveform. Announced once to screen
 * readers; halts smoothly under reduced motion.
 */
export function ThinkingIndicator({ label = "Assistant is thinking" }: { label?: string }) {
  return <AiThinkingLoader variant="glass" size={24} label={label} />;
}
