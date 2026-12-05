import type { JSX } from "react";
import { ArrowDown10, ArrowDown01, ArrowDownAZ, ArrowDownZA, History, type LucideIcon } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPositioner,
  DropdownMenuTrigger,
} from "@/components/ui/DropdownMenu";
import { Icon } from "@/components/ui/appPrimitives";
import { PROJECT_SORT_ORDERS, type ProjectSortOrder, type ProjectSortOrderChangeHandler } from "@/lib/sortProjects";

interface ISortOrderOption {
  label: string;
  icon: LucideIcon;
}

const SORT_ORDER_OPTIONS: Record<ProjectSortOrder, ISortOrderOption> = {
  "name-asc": { label: "Name (A–Z)", icon: ArrowDownAZ },
  "name-desc": { label: "Name (Z–A)", icon: ArrowDownZA },
  "updated-desc": { label: "Recently changed", icon: History },
  "issues-desc": { label: "Most open issues", icon: ArrowDown10 },
  "issues-asc": { label: "Fewest open issues", icon: ArrowDown01 },
};

interface IProjectSortMenuProps {
  sortOrder: ProjectSortOrder;
  onSortOrderChange: ProjectSortOrderChangeHandler;
}

export function ProjectSortMenu({ sortOrder, onSortOrderChange }: IProjectSortMenuProps): JSX.Element {
  const current = SORT_ORDER_OPTIONS[sortOrder];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        variant="toolbar"
        size="toolbar"
        aria-label={`Sort projects: ${current.label}`}
        title={`Sort projects: ${current.label}`}
      >
        <Icon icon={current.icon} tone="muted" />
      </DropdownMenuTrigger>
      <DropdownMenuPositioner align="end">
        <DropdownMenuContent>
          {PROJECT_SORT_ORDERS.map((order) => {
            const option = SORT_ORDER_OPTIONS[order];
            return (
              <DropdownMenuItem key={order} selected={order === sortOrder} onClick={() => onSortOrderChange(order)}>
                <Icon icon={option.icon} />
                {option.label}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenuPositioner>
    </DropdownMenu>
  );
}
