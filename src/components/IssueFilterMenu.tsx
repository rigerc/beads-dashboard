import type { JSX } from "react";
import type { LucideIcon } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuPositioner,
  DropdownMenuTrigger,
} from "@/components/ui/DropdownMenu";
import { Icon, Text } from "@/components/ui/appPrimitives";

export type FilterSelectionHandler = (selected: string[]) => void;

interface IIssueFilterMenuProps {
  label: string;
  icon: LucideIcon;
  options: string[];
  selected: string[];
  onChange: FilterSelectionHandler;
}

/** A multi-select filter; the menu stays open while options are toggled. */
export function IssueFilterMenu({ label, icon, options, selected, onChange }: IIssueFilterMenuProps): JSX.Element {
  // A selection can outlive its last issue (a bookmarked address, say) and must stay removable.
  const allOptions = Array.from(new Set([...options, ...selected])).sort();

  return (
    <div data-testid="IssueFilterMenu">
      <DropdownMenu>
        <DropdownMenuTrigger variant="outline" size="default" tone="accent" disabled={allOptions.length === 0}>
          <Icon icon={icon} dataIcon="inline-start" />
          <span className="sr-only lg:not-sr-only">{label}</span>
          {selected.length > 0 && <Text variant="monoMuted">{selected.length}</Text>}
        </DropdownMenuTrigger>
        <DropdownMenuPositioner align="end">
          <DropdownMenuContent width="narrow">
            {allOptions.map((option) => (
              <DropdownMenuCheckboxItem
                key={option}
                checked={selected.includes(option)}
                onCheckedChange={(isChecked) =>
                  onChange(isChecked ? [...selected, option] : selected.filter((candidate) => candidate !== option))
                }
              >
                {option}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenuPositioner>
      </DropdownMenu>
    </div>
  );
}
