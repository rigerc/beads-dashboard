import type { JSX } from "react";
import { ArrowUpDown } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPositioner,
  DropdownMenuTrigger,
} from "@/components/ui/DropdownMenu";
import { Icon } from "@/components/ui/appPrimitives";
import { ISSUE_SORT_LABELS, ISSUE_SORTS } from "@/lib/issueListView";
import type { IssueSort } from "../types";

export type IssueSortChangeHandler = (sort: IssueSort) => void;

interface IIssueSortMenuProps {
  sort: IssueSort;
  onSortChange: IssueSortChangeHandler;
}

export function IssueSortMenu({ sort, onSortChange }: IIssueSortMenuProps): JSX.Element {
  return (
    <div data-testid="IssueSortMenu">
      <DropdownMenu>
        <DropdownMenuTrigger
          variant="outline"
          size="default"
          tone="accent"
          aria-label={`Sort issues: ${ISSUE_SORT_LABELS[sort]}`}
        >
          <Icon icon={ArrowUpDown} dataIcon="inline-start" />
          <span className="hidden lg:inline">{sort === "default" ? "Sort" : ISSUE_SORT_LABELS[sort]}</span>
        </DropdownMenuTrigger>
        <DropdownMenuPositioner align="end">
          <DropdownMenuContent width="narrow">
            {ISSUE_SORTS.map((option) => (
              <DropdownMenuItem key={option} selected={sort === option} onClick={() => onSortChange(option)}>
                {ISSUE_SORT_LABELS[option]}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenuPositioner>
      </DropdownMenu>
    </div>
  );
}
