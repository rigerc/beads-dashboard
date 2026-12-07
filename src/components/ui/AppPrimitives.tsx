import { GripVertical, Search, type LucideIcon } from "lucide-react";
import { cva, type VariantProps } from "class-variance-authority";
import type {
  DragEventHandler,
  FormEventHandler,
  JSX,
  KeyboardEventHandler,
  PointerEventHandler,
  ReactNode,
} from "react";

import type { IssueStatus } from "@/types";
import { cn } from "@/lib/utils";

type StatusTone = IssueStatus | "ready" | "overdue";
type IconTone = VariantProps<typeof iconVariants>["tone"];

const iconVariants = cva("shrink-0", {
  variants: {
    size: {
      xs: "size-3",
      sm: "size-3.5",
      md: "size-4",
      lg: "size-5",
      xl: "size-6",
    },
    tone: {
      default: "text-current",
      muted: "text-muted",
      primary: "text-primary",
      secondary: "text-secondary",
      accent: "text-accent",
      success: "text-[var(--color-status-closed)]",
      warning: "text-[var(--color-priority-high)]",
      danger: "text-destructive",
      open: "text-[var(--color-status-open)]",
      in_progress: "text-[var(--color-status-progress)] animate-pulse",
      closed: "text-[var(--color-status-closed)]",
      blocked: "text-destructive",
      deferred: "text-muted",
      ready: "text-[var(--color-status-closed)]",
      overdue: "text-destructive",
      priorityUrgent: "text-[var(--color-priority-urgent)]",
      priorityHigh: "text-[var(--color-priority-high)]",
      priorityMedium: "text-[var(--color-priority-medium)]",
      priorityLow: "text-[var(--color-priority-low)]",
    },
    animation: {
      none: "",
      spin: "animate-spin",
    },
    placement: {
      default: "",
      search: "absolute top-1/2 left-3 -translate-y-1/2",
    },
  },
  defaultVariants: {
    size: "md",
    tone: "default",
    animation: "none",
    placement: "default",
  },
});

interface IAppPrimitivesIconProps extends VariantProps<typeof iconVariants> {
  icon: LucideIcon;
  dataIcon?: "inline-start" | "inline-end";
}

function AppPrimitivesIcon({
  icon: IconComponent,
  size,
  tone,
  animation,
  placement,
  dataIcon,
}: IAppPrimitivesIconProps): JSX.Element {
  return (
    <IconComponent
      data-testid="AppPrimitivesIcon"
      data-icon={dataIcon}
      className={iconVariants({ size, tone, animation, placement })}
    />
  );
}

const textVariants = cva("", {
  variants: {
    variant: {
      title: "text-lg font-semibold text-primary",
      body: "text-sm text-secondary",
      bodyPrimary: "text-sm text-primary",
      muted: "text-xs text-muted",
      monoMuted: "font-mono text-xs text-muted",
      monoSecondary: "font-mono text-xs text-secondary",
      tinyMuted: "text-[10px] text-muted uppercase tracking-wider",
      sectionLabel: "text-xs font-medium text-muted uppercase tracking-wider",
      sectionLabelOpen: "text-xs font-medium uppercase tracking-wider text-[var(--color-status-open)]",
      sectionLabelProgress: "text-xs font-medium uppercase tracking-wider text-[var(--color-status-progress)]",
      sectionLabelBlocked: "text-xs font-medium uppercase tracking-wider text-destructive",
      sectionLabelDeferred: "text-xs font-medium uppercase tracking-wider text-muted",
      sectionLabelClosed: "text-xs font-medium uppercase tracking-wider text-[var(--color-status-closed)]",
      danger: "text-sm text-destructive",
      warning: "text-sm text-[var(--color-priority-high)]",
      success: "text-sm text-[var(--color-status-closed)]",
      projectValid: "text-xs text-[var(--color-status-closed)]",
      projectWarning: "text-xs text-[var(--color-priority-high)]",
      statHeader: "text-xs font-medium text-primary",
      statLabel: "text-[10px] text-muted uppercase tracking-wider",
      brand: "text-sm font-semibold",
      navTitle: "text-sm text-primary",
      navTitleStrong: "text-sm font-medium text-primary",
      issueRowId: "max-w-24 shrink-0 font-mono text-xs text-muted sm:max-w-32",
      issueRowTitle: "flex-1 text-sm text-primary",
      issueRowTitleWrapped: "line-clamp-2 text-sm whitespace-normal break-words text-primary",
      issueRowDescription: "mt-1 text-xs leading-relaxed text-secondary",
      issueRowTime: "w-12 shrink-0 text-right font-mono text-xs text-muted",
      issueType: "text-[10px] font-mono text-muted uppercase",
      kanbanTitle: "text-sm text-primary line-clamp-2",
      kanbanEmpty: "py-8 text-center text-xs text-muted",
      kanbanDropHint: "py-8 text-center text-xs text-accent",
      kanbanCount: "ml-auto font-mono text-xs text-muted",
    },
    wrap: {
      default: "",
      truncate: "truncate",
      breakAll: "break-all",
      noWrap: "whitespace-nowrap",
    },
    align: {
      default: "",
      center: "text-center",
      right: "text-right",
    },
  },
  defaultVariants: {
    variant: "body",
    wrap: "default",
    align: "default",
  },
});

interface IAppPrimitivesTextProps extends VariantProps<typeof textVariants> {
  as?: "span" | "p" | "div" | "code" | "h1";
  children: ReactNode;
  title?: string;
}

function AppPrimitivesText({
  as = "span",
  variant,
  wrap,
  align,
  children,
  title,
}: IAppPrimitivesTextProps): JSX.Element {
  const className = textVariants({ variant, wrap, align });

  if (as === "p") {
    return (
      <p data-testid="AppPrimitivesText" className={className} title={title}>
        {children}
      </p>
    );
  }

  if (as === "div") {
    return (
      <div data-testid="AppPrimitivesText" className={className} title={title}>
        {children}
      </div>
    );
  }

  if (as === "code") {
    return (
      <code
        data-testid="AppPrimitivesText"
        className={cn("block overflow-x-auto rounded bg-surface px-2 py-1", className)}
        title={title}
      >
        {children}
      </code>
    );
  }

  if (as === "h1") {
    return (
      <h1 data-testid="AppPrimitivesText" className={className} title={title}>
        {children}
      </h1>
    );
  }

  return (
    <span data-testid="AppPrimitivesText" className={className} title={title}>
      {children}
    </span>
  );
}

const stackVariants = cva("", {
  variants: {
    variant: {
      form: "mt-4 flex flex-col gap-4",
      dialogBody: "mt-4 flex flex-col gap-4",
      field: "flex flex-col gap-1.5",
      fieldGrid: "grid grid-cols-2 gap-4",
      row: "flex items-center gap-2",
      rowWide: "flex flex-wrap items-center justify-between gap-x-4 gap-y-2",
      actions: "flex justify-end gap-2 pt-2",
      section: "flex flex-col gap-2",
      spaciousSection: "flex flex-col gap-3",
      list: "flex flex-col gap-1",
      cardList: "flex flex-col gap-3",
      wrap: "flex flex-wrap items-center gap-2",
      centered: "flex items-center justify-center",
      page: "flex h-dvh min-w-0 flex-1 flex-col overflow-hidden bg-void",
      settingsRow: "flex items-start gap-2",
      settingsDetails: "flex flex-col gap-1 text-xs text-muted",
      settingsActions: "flex gap-2",
      dialogScroll: "flex max-h-[420px] flex-col gap-3 overflow-y-auto pr-1",
      loadingLine: "flex items-center justify-center gap-2 py-12 text-sm text-muted",
      panelHeader: "flex items-center justify-between gap-3",
      sidebarHeader: "border-b border-border p-4",
      // Leaves room for the sheet's close button in the top-right corner.
      sidebarHeaderSheet: "border-b border-border p-4 pr-12",
      sidebarSheet: "flex h-full min-h-0 flex-col overflow-hidden",
      sidebarHeaderRow: "flex items-center justify-between",
      sidebarBrand: "flex items-center gap-2",
      sidebarActions: "flex items-center gap-1",
      sidebarTopNav: "px-2 pt-3",
      sidebarSectionLabel: "flex items-center justify-between py-1.5 pr-2 pl-4",
      sidebarProjectList: "flex flex-col gap-0.5 pb-4",
      navTextBlock: "min-w-0 flex-1",
      priorityCompact: "flex h-4 items-center",
      priorityFull: "flex h-full items-stretch py-1",
      issueRowHeader: "flex items-center gap-2",
      issueListHeader: "sticky top-0 z-10 border-b border-border bg-deep/50 backdrop-blur-sm",
      issueListHeaderContent: "px-4 py-3",
      issueListTitle: "flex min-w-0 flex-1 items-center gap-2",
      issueListToolbar: "flex flex-wrap items-center gap-2 px-4 py-2 md:py-3",
      // Search and filters take their own line on phones and sit beside the title from md up.
      issueListRefine: "order-last flex w-full items-center gap-2 md:order-none md:w-auto",
      issueListSearch: "min-w-0 flex-1 md:flex-none",
      activeFilterBar: "flex flex-wrap items-center gap-1.5 border-t border-border/50 px-4 py-2",
      mobileOnly: "md:hidden",
      viewToggle: "box-border flex h-11 items-stretch gap-0.5 rounded-md bg-surface p-0.5 md:h-9",
      statusTabs: "scroll-fade-x flex gap-1 scroll-px-4 overflow-x-auto px-4",
      kanbanBoard: "flex h-full gap-4 p-4",
      kanbanColumnHeader: "flex items-center gap-2 border-b border-border p-2 pl-3",
      kanbanColumnRail: "flex flex-col items-center gap-3 py-2",
      kanbanColumnContent: "flex flex-col gap-2 p-2",
      kanbanCardBody: "min-w-0 flex-1",
      kanbanCardContent: "flex items-stretch gap-2",
      loadingState: "flex h-64 items-center justify-center",
      emptyState: "flex h-64 flex-col items-center justify-center text-center",
      contentPadded: "flex flex-col gap-6 p-4",
    },
  },
});

interface IAppPrimitivesStackProps extends VariantProps<typeof stackVariants> {
  as?: "div" | "form" | "header" | "section";
  children: ReactNode;
  onSubmit?: FormEventHandler<HTMLFormElement>;
  testId?: string;
}

function AppPrimitivesStack({
  as = "div",
  variant,
  children,
  onSubmit,
  testId,
}: IAppPrimitivesStackProps): JSX.Element {
  const className = stackVariants({ variant });
  const dataTestId = testId ?? "AppPrimitivesStack";

  if (as === "form") {
    return (
      <form className={className} onSubmit={onSubmit} data-testid={dataTestId}>
        {children}
      </form>
    );
  }

  if (as === "header") {
    return (
      <header className={className} data-testid={dataTestId}>
        {children}
      </header>
    );
  }

  if (as === "section") {
    return (
      <section className={className} data-testid={dataTestId}>
        {children}
      </section>
    );
  }

  return (
    <div className={className} data-testid={dataTestId}>
      {children}
    </div>
  );
}

const panelVariants = cva("rounded-lg border", {
  variants: {
    variant: {
      surface: "border-border bg-surface px-3 py-2 text-sm text-muted",
      subtle: "border-border bg-surface/40 p-3",
      row: "border-border bg-surface/60 p-3",
      dashedEmpty: "border-dashed border-border px-4 py-8 text-center text-sm text-muted",
      destructive: "border-destructive/30 bg-destructive/10 px-3 py-3 text-sm text-secondary",
      code: "border-border bg-void p-3 text-xs leading-relaxed text-secondary",
      calloutSuccess: "border-transparent bg-[var(--color-status-closed)]/10 p-2",
      issueSectionHeader: "rounded-none border-x-0 border-t-0 border-border bg-surface/30 px-4 py-2",
      emptyIcon: "flex size-12 items-center justify-center rounded-full border-transparent bg-surface p-0",
    },
  },
  defaultVariants: {
    variant: "surface",
  },
});

interface IAppPrimitivesPanelProps extends VariantProps<typeof panelVariants> {
  as?: "div" | "pre";
  children: ReactNode;
  role?: "alert";
  testId?: string;
}

function AppPrimitivesPanel({ as = "div", variant, children, role, testId }: IAppPrimitivesPanelProps): JSX.Element {
  const dataTestId = testId ?? "AppPrimitivesPanel";

  if (as === "pre") {
    return (
      <pre className={cn(panelVariants({ variant }), "max-h-80 overflow-auto")} data-testid={dataTestId}>
        {children}
      </pre>
    );
  }

  return (
    <div className={panelVariants({ variant })} role={role} data-testid={dataTestId}>
      {children}
    </div>
  );
}

interface IAppPrimitivesFieldProps {
  label: string;
  children: ReactNode;
}

function AppPrimitivesField({ label, children }: IAppPrimitivesFieldProps): JSX.Element {
  return (
    <label data-testid="AppPrimitivesField" className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-muted uppercase tracking-wider">{label}</span>
      {children}
    </label>
  );
}

interface IAppPrimitivesSectionHeadingProps {
  children: ReactNode;
  icon?: LucideIcon;
  action?: ReactNode;
}

function AppPrimitivesSectionHeading({ children, icon, action }: IAppPrimitivesSectionHeadingProps): JSX.Element {
  return (
    <h3
      data-testid="AppPrimitivesSectionHeading"
      className="mb-2 flex items-center gap-2 text-xs font-medium text-muted uppercase tracking-wider"
    >
      {icon && <AppPrimitivesIcon icon={icon} size="xs" />}
      {children}
      {action}
    </h3>
  );
}

interface IAppPrimitivesPillProps {
  children: ReactNode;
  title?: string;
  variant?: "default" | "compact" | "count";
}

function AppPrimitivesPill({ children, title, variant = "default" }: IAppPrimitivesPillProps): JSX.Element {
  const className = cn(
    "shrink-0 rounded bg-surface font-mono text-xs text-muted",
    variant === "default" && "px-2 py-0.5",
    variant === "compact" && "px-1.5 py-0.5",
    variant === "count" &&
      "flex h-5 min-w-5 items-center justify-center px-1 py-0 text-[10px] font-medium text-secondary",
  );

  return (
    <span data-testid="AppPrimitivesPill" className={className} title={title}>
      {children}
    </span>
  );
}

interface IAppPrimitivesPriorityBarProps {
  priority: number;
  fullHeight?: boolean;
}

function AppPrimitivesPriorityBar({ priority, fullHeight = false }: IAppPrimitivesPriorityBarProps): JSX.Element {
  const priorityClass = priorityBarToneClass(priority);

  return (
    <span
      data-testid="AppPrimitivesPriorityBar"
      className={cn("min-h-4 w-[3px] rounded-[2px]", priorityClass, fullHeight && "h-full")}
    />
  );
}

function priorityBarToneClass(priority: number): string {
  if (priority === 0) {
    return "bg-[var(--color-priority-urgent)] shadow-[0_0_6px_var(--color-priority-urgent)]";
  }

  if (priority === 1) {
    return "bg-[var(--color-priority-high)]";
  }

  if (priority === 2) {
    return "bg-[var(--color-priority-medium)]";
  }

  if (priority === 3) {
    return "bg-[var(--color-priority-low)]";
  }

  return "bg-[var(--color-priority-backlog)]";
}

interface IAppPrimitivesStatusCountProps {
  status: StatusTone;
  count: number;
}

function AppPrimitivesStatusCount({ status, count }: IAppPrimitivesStatusCountProps): JSX.Element {
  return (
    <span
      data-testid="AppPrimitivesStatusCount"
      className={cn("ml-1.5 font-mono opacity-60", statusCountToneClass(status, count))}
    >
      {count}
    </span>
  );
}

function statusCountToneClass(status: StatusTone, count: number): string {
  if (count <= 0) {
    return "";
  }

  if (status === "ready") {
    return "text-[var(--color-status-closed)]";
  }

  if (status === "overdue" || status === "blocked") {
    return "text-destructive";
  }

  return "";
}

interface IAppPrimitivesSearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  shortcutHint?: string;
}

function AppPrimitivesSearchInput({
  value,
  onChange,
  placeholder,
  shortcutHint,
}: IAppPrimitivesSearchInputProps): JSX.Element {
  return (
    <div data-testid="AppPrimitivesSearchInput" className="relative w-full md:w-auto">
      <AppPrimitivesIcon icon={Search} tone="muted" placement="search" />
      <input
        type="text"
        data-search-input=""
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-9 w-full rounded-lg border border-border bg-surface pr-3 pl-9 text-sm transition-all placeholder:text-muted focus:border-accent focus:ring-2 focus:ring-accent/50 focus:outline-none md:w-56"
      />
      {shortcutHint && (
        <span className="absolute top-1/2 right-3 hidden -translate-y-1/2 rounded-sm md:block border border-border bg-surface px-1.5 py-0.5 font-mono text-[11px] font-medium text-muted">
          {shortcutHint}
        </span>
      )}
    </div>
  );
}

interface IAppPrimitivesDefinitionGridProps {
  children: ReactNode;
}

function AppPrimitivesDefinitionGrid({ children }: IAppPrimitivesDefinitionGridProps): JSX.Element {
  return (
    <dl
      data-testid="AppPrimitivesDefinitionGrid"
      className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-surface p-3 text-xs sm:grid-cols-2"
    >
      {children}
    </dl>
  );
}

interface IAppPrimitivesDefinitionItemProps {
  term: string;
  children: ReactNode;
  wide?: boolean;
}

function AppPrimitivesDefinitionItem({ term, children, wide = false }: IAppPrimitivesDefinitionItemProps): JSX.Element {
  return (
    <div data-testid="AppPrimitivesDefinitionItem" className={wide ? "sm:col-span-2" : undefined}>
      <dt className="text-muted">{term}</dt>
      <dd className="mt-1 break-all font-mono text-secondary">{children}</dd>
    </div>
  );
}

interface IAppPrimitivesSidebarShellProps {
  id: string;
  width: number;
  children: ReactNode;
  testId?: string;
}

function AppPrimitivesSidebarShell({ id, width, children, testId }: IAppPrimitivesSidebarShellProps): JSX.Element {
  return (
    <aside
      id={id}
      className="relative hidden h-dvh shrink-0 flex-col overflow-hidden border-r border-border bg-deep md:flex"
      style={{ width }}
      data-testid={testId ?? "AppPrimitivesSidebarShell"}
    >
      {children}
    </aside>
  );
}

interface IAppPrimitivesSidebarIconTileProps {
  icon: LucideIcon;
  tone?: IconTone;
  variant?: "brand" | "project" | "count";
}

function AppPrimitivesSidebarIconTile({
  icon,
  tone = "accent",
  variant = "brand",
}: IAppPrimitivesSidebarIconTileProps): JSX.Element {
  const className = cn(
    "flex shrink-0 items-center justify-center rounded-md",
    variant === "brand" && "size-7 bg-accent/20",
    variant === "project" && "size-8 bg-surface transition-colors group-hover:bg-elevated",
    variant === "count" && "size-5 rounded-full bg-surface",
  );

  return (
    <span data-testid="AppPrimitivesSidebarIconTile" className={className}>
      <AppPrimitivesIcon icon={icon} tone={tone} />
    </span>
  );
}

interface IAppPrimitivesSidebarResizeHandleProps {
  sidebarId: string;
  minWidth: number;
  maxWidth: number;
  width: number;
  isResizing: boolean;
  onKeyDown: KeyboardEventHandler<HTMLDivElement>;
  onPointerDown: PointerEventHandler<HTMLDivElement>;
}

function AppPrimitivesSidebarResizeHandle({
  sidebarId,
  minWidth,
  maxWidth,
  width,
  isResizing,
  onKeyDown,
  onPointerDown,
}: IAppPrimitivesSidebarResizeHandleProps): JSX.Element {
  return (
    <div
      data-testid="AppPrimitivesSidebarResizeHandle"
      role="separator"
      aria-controls={sidebarId}
      aria-label="Resize sidebar"
      aria-orientation="vertical"
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      aria-valuenow={width}
      aria-valuetext={`${width} pixels wide`}
      tabIndex={0}
      className={cn(
        "group absolute top-0 right-0 bottom-0 w-2 cursor-col-resize touch-none rounded-sm transition-colors hover:bg-accent/30 focus-visible:ring-2 focus-visible:ring-accent/70 focus-visible:outline-none",
        isResizing && "bg-accent/50",
      )}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
    >
      <span className="absolute top-1/2 right-0 flex h-8 w-4 -translate-y-1/2 items-center justify-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
        <AppPrimitivesIcon icon={GripVertical} size="xs" tone="muted" />
      </span>
    </div>
  );
}

interface IAppPrimitivesKanbanColumnProps {
  children: ReactNode;
  isDropTarget: boolean;
  isCollapsed?: boolean;
  onDragOver: DragEventHandler<HTMLDivElement>;
  onDragLeave: () => void;
  onDrop: DragEventHandler<HTMLDivElement>;
}

function AppPrimitivesKanbanColumn({
  children,
  isDropTarget,
  isCollapsed = false,
  onDragOver,
  onDragLeave,
  onDrop,
}: IAppPrimitivesKanbanColumnProps): JSX.Element {
  return (
    <div
      data-testid="AppPrimitivesKanbanColumn"
      className={cn(
        "flex shrink-0 snap-start flex-col rounded-lg bg-surface/30 transition-all",
        // Expanded columns share the width from md up, and scroll sideways once they would get too narrow.
        isCollapsed ? "w-11 items-center" : "w-72 md:w-auto md:min-w-52 md:flex-1 md:shrink md:basis-0",
        isDropTarget && "bg-accent/5 ring-2 ring-accent/50",
      )}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {children}
    </div>
  );
}

interface IAppPrimitivesKanbanIssueCardProps {
  children: ReactNode;
  draggable: boolean;
  isMovable: boolean;
  isDragging: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
}

function AppPrimitivesKanbanIssueCard({
  children,
  draggable,
  isMovable,
  isDragging,
  onDragStart,
  onDragEnd,
}: IAppPrimitivesKanbanIssueCardProps): JSX.Element {
  return (
    <div
      data-testid="AppPrimitivesKanbanIssueCard"
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={cn(
        "relative w-full overflow-hidden rounded-lg border border-transparent bg-deep text-left transition-colors hover:border-border hover:bg-elevated",
        isMovable && "cursor-grab active:cursor-grabbing",
        isDragging && "opacity-50",
      )}
    >
      {children}
    </div>
  );
}

function AppPrimitivesTimelineDot(): JSX.Element {
  return <div data-testid="AppPrimitivesTimelineDot" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-border" />;
}

export const AppPrimitives = Object.assign(
  function AppPrimitives(): JSX.Element {
    return <div data-testid="AppPrimitives" hidden />;
  },
  {
    DefinitionGrid: AppPrimitivesDefinitionGrid,
    DefinitionItem: AppPrimitivesDefinitionItem,
    Field: AppPrimitivesField,
    Icon: AppPrimitivesIcon,
    KanbanColumn: AppPrimitivesKanbanColumn,
    KanbanIssueCard: AppPrimitivesKanbanIssueCard,
    Panel: AppPrimitivesPanel,
    Pill: AppPrimitivesPill,
    PriorityBar: AppPrimitivesPriorityBar,
    SearchInput: AppPrimitivesSearchInput,
    SectionHeading: AppPrimitivesSectionHeading,
    SidebarIconTile: AppPrimitivesSidebarIconTile,
    SidebarResizeHandle: AppPrimitivesSidebarResizeHandle,
    SidebarShell: AppPrimitivesSidebarShell,
    Stack: AppPrimitivesStack,
    StatusCount: AppPrimitivesStatusCount,
    Text: AppPrimitivesText,
    TimelineDot: AppPrimitivesTimelineDot,
  },
);
