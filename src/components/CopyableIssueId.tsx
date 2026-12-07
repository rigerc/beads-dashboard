import { Copy } from "lucide-react";
import type { JSX } from "react";

import { Button } from "@/components/ui/Button";
import { Icon, Text } from "@/components/ui/appPrimitives";
import { copyIssueId } from "@/lib/clipboard";

interface ICopyableIssueIdProps {
  id: string;
}

/** An issue ID with its copy control, for surfaces that are not themselves a button. */
export function CopyableIssueId({ id }: ICopyableIssueIdProps): JSX.Element {
  return (
    <span className="inline-flex min-w-0 items-center gap-1" data-testid="CopyableIssueId">
      <Text variant="monoMuted" wrap="truncate" title={id}>
        {id}
      </Text>
      <Button
        onClick={() => void copyIssueId(id)}
        variant="toolbar"
        size="icon-xs"
        className="touch-target shrink-0"
        aria-label={`Copy ${id}`}
        title="Copy issue ID"
      >
        <Icon icon={Copy} size="xs" tone="muted" />
      </Button>
    </span>
  );
}
