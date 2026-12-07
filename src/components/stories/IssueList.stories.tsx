import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, within } from "storybook/test";

import { COLLAPSED_EPICS_KEY, EXPANDED_EPICS_KEY } from "@/lib/epicExpansion";
import { dashboardStoryFixtures } from "@/stories/dashboardStoryFixtures";
import { IssueList } from "../IssueList";

const meta: Meta<typeof IssueList> = {
  component: IssueList,
  title: "beads-dashboard/components/IssueList",
  parameters: {
    layout: "fullscreen",
  },
  // Each story starts from the defaults: All and Epics collapsed, filtered tabs open.
  beforeEach: () => {
    window.localStorage.removeItem(EXPANDED_EPICS_KEY);
    window.localStorage.removeItem(COLLAPSED_EPICS_KEY);
  },
};

export default meta;
type Story = StoryObj<typeof IssueList>;

export const Default: Story = {
  args: {
    issues: dashboardStoryFixtures.issues,
    selectedProject: null,
    onSelectIssue: fn(),
    onFiltersChange: fn(),
    onViewModeChange: fn(),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const search = canvas.getByPlaceholderText("Search issues...");

    await userEvent.type(search, "billing");
    await expect(canvas.getByText("Ship billing API pagination")).toBeVisible();
    await expect(canvas.queryByText("Investigate websocket reconnect failure")).not.toBeInTheDocument();

    await userEvent.clear(search);
    await userEvent.click(canvas.getByRole("button", { name: /Ready/i }));

    await expect(canvas.getByText("Refresh keyboard shortcut help copy")).toBeVisible();

    await userEvent.click(canvas.getByRole("button", { name: /Refresh keyboard shortcut help copy/i }));
    await expect(args.onSelectIssue).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "ALPHA-103",
      }),
    );

    await userEvent.click(canvas.getByRole("button", { name: /All/i }));
    await userEvent.click(canvas.getByRole("button", { name: "Kanban view" }));
    await expect(args.onViewModeChange).toHaveBeenCalledWith("kanban");

    await expect(canvas.getAllByText("In Progress").length).toBeGreaterThan(0);
    await expect(canvas.getAllByText("Deferred").length).toBeGreaterThan(0);
  },
};

export const KeyboardOrder: Story = {
  args: {
    issues: dashboardStoryFixtures.issues,
    selectedProject: null,
    onSelectIssue: fn(),
    onFiltersChange: fn(),
    onViewModeChange: fn(),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const rows = canvas.getAllByTestId("IssueRow--button");

    // j walks the rows as they appear, which is not the order the issues arrive in.
    for (const row of rows.slice(0, 3)) {
      await userEvent.keyboard("j");
      await expect(row).toHaveFocus();
    }

    await userEvent.keyboard("{Enter}");
    await expect(args.onSelectIssue).toHaveBeenCalledTimes(1);
    await expect(rows[2]).toHaveTextContent((args.onSelectIssue as ReturnType<typeof fn>).mock.calls[0][0].title);
  },
};

export const CopyFocusedIssue: Story = {
  args: {
    issues: dashboardStoryFixtures.issues,
    selectedProject: null,
    onSelectIssue: fn(),
    onFiltersChange: fn(),
    onViewModeChange: fn(),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const writeText = fn();
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });

    const row = canvas.getByRole("button", { name: /Investigate websocket reconnect failure/i });
    row.focus();
    await userEvent.keyboard("c");

    await expect(writeText).toHaveBeenCalledWith("ALPHA-101");
    await expect(args.onSelectIssue).not.toHaveBeenCalled();
  },
};

export const Filtering: Story = {
  args: {
    issues: dashboardStoryFixtures.issues,
    selectedProject: null,
    onSelectIssue: fn(),
    onFiltersChange: fn(),
    onViewModeChange: fn(),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const documentBody = within(canvasElement.ownerDocument.body);

    await userEvent.click(canvas.getByRole("button", { name: /^Labels/ }));
    await userEvent.click(await documentBody.findByRole("menuitemcheckbox", { name: "api" }));
    await userEvent.keyboard("{Escape}");
    await expect(canvas.getByText("Ship billing API pagination")).toBeVisible();
    await expect(canvas.queryByText("Investigate websocket reconnect failure")).not.toBeInTheDocument();

    await userEvent.click(canvas.getByRole("button", { name: "Remove label filter api" }));
    await expect(canvas.getByText("Investigate websocket reconnect failure")).toBeVisible();

    await userEvent.click(canvas.getByRole("button", { name: /^Deferred\s*\d+$/ }));
    await expect(canvas.getByText("Write release note draft")).toBeVisible();
    await expect(canvas.queryByText("Ship billing API pagination")).not.toBeInTheDocument();
  },
};

export const EpicGrouping: Story = {
  args: {
    issues: dashboardStoryFixtures.epicIssues,
    selectedProject: null,
    onSelectIssue: fn(),
    onFiltersChange: fn(),
    onViewModeChange: fn(),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.getByText("Ship the release notes epic")).toBeVisible();
    await expect(canvas.getByText("1/2")).toBeVisible();

    // Epics start collapsed; the chevron reveals their children.
    await expect(canvas.getByText("Draft release notes")).not.toBeVisible();
    const expand = canvas.getByRole("button", { name: "Expand GAMMA-301" });
    await expect(expand).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(expand);
    await expect(canvas.getByText("Draft release notes")).toBeVisible();
    await expect(canvas.getByText("Review release notes")).toBeVisible();

    const collapse = canvas.getByRole("button", { name: "Collapse GAMMA-301" });
    await expect(collapse).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(collapse);
    await expect(canvas.getByText("Draft release notes")).not.toBeVisible();

    await userEvent.click(canvas.getByRole("button", { name: /Epics/i }));
    await expect(canvas.queryByText("No issues found")).not.toBeInTheDocument();
    await expect(canvas.getByText("Ship the release notes epic")).toBeVisible();
  },
};

export const EpicGroupingFilteredTab: Story = {
  args: {
    issues: dashboardStoryFixtures.epicIssues,
    selectedProject: null,
    onSelectIssue: fn(),
    onFiltersChange: fn(),
    onViewModeChange: fn(),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: /^Open\b/ }));

    // Filtered tabs group their matching work under the epic and start open.
    await expect(canvas.getByText("Ship the release notes epic")).toBeVisible();
    await expect(canvas.getByText("Review release notes")).toBeVisible();
    await expect(canvas.queryByText("Draft release notes")).not.toBeInTheDocument();

    await userEvent.click(canvas.getByRole("button", { name: "Collapse GAMMA-301" }));
    await expect(canvas.getByText("Review release notes")).not.toBeVisible();
  },
};

export const EpicGroupingKanban: Story = {
  args: {
    issues: dashboardStoryFixtures.epicIssues,
    selectedProject: null,
    viewMode: "kanban",
    onSelectIssue: fn(),
    onFiltersChange: fn(),
    onViewModeChange: fn(),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.getByText("Ship the release notes epic")).toBeVisible();
    await expect(canvas.queryByText("Draft release notes")).not.toBeInTheDocument();

    await userEvent.click(canvas.getByRole("button", { name: "Expand GAMMA-301" }));
    await expect(canvas.getByText("Draft release notes")).toBeVisible();
    await expect(canvas.getByText("Review release notes")).toBeVisible();

    await userEvent.click(canvas.getByRole("button", { name: "Collapse GAMMA-301" }));
    await expect(canvas.queryByText("Draft release notes")).not.toBeInTheDocument();
  },
};
