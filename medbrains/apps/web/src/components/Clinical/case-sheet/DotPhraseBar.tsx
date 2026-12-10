import { Menu, Text } from "@mantine/core";
import { IconBolt } from "@tabler/icons-react";
import { useMemo } from "react";
import { Button } from "@/components/ui";
import { loadDotPhrases, renderDotPhraseBody } from "./dot-phrases";

interface DotPhraseBarProps {
  /** Called with rendered HTML snippet to append to the active note section. */
  onInsert: (html: string) => void;
}

/** Compact clinician DotPhrase menu for 1-click insertion in SOAP sections (MB-278). */
export function DotPhraseBar({ onInsert }: DotPhraseBarProps) {
  const phrases = useMemo(() => loadDotPhrases(), []);

  return (
    <Menu position="bottom-start" shadow="md" width={280}>
      <Menu.Target>
        <Button
          size="xs"
          tone="ghost"
          leftSection={<IconBolt size={14} />}
          aria-label="Insert clinical dot phrase"
        >
          .Phrases
        </Button>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>DotPhrases (or type .dm2, .htn, .normal)</Menu.Label>
        {phrases.map((phrase) => (
          <Menu.Item
            key={phrase.trigger}
            onClick={() => onInsert(`<p>${renderDotPhraseBody(phrase.body)}</p>`)}
          >
            <Text size="xs" fw={600} ff="var(--mb-font-mono)">
              {phrase.trigger} — {phrase.label}
            </Text>
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}
