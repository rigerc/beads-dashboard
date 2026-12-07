import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, within } from "storybook/test";

import { COLLAPSED_EPIC_EXPANSION } from "@/lib/epicExpansion";
import { buildIssueListModel, DEFAULT_ISSUE_FILTERS } from "@/lib/issueListView";
import { dashboardStoryFixtures } from "@/stories/dashboardStoryFixtures";
import { KanbanBoard } from "../KanbanBoard";

const { columns } = buildIssueListModel({
  issues: dashboardStoryFixtures.issues,
  filters: DEFAULT_ISSUE_FILTERS,
  viewMode: "kanban",
});

const meta: Meta<typeof KanbanBoard> = {
  component: KanbanBoard,
  title: "beads-dashboard/components/KanbanBoard",
  parameters: {
    layout: "fullscreen",
  },
};

export default meta;
type Story = StoryObj<typeof KanbanBoard>;

const Default: Story = {
  args: {
    columns,
    collapsedColumns: ["closed"],
    onToggleColumn: fn(),
    epicExpansion: COLLAPSED_EPIC_EXPANSION,
    onToggleEpic: fn(),
    focusedKey: null,
    showProject: true,
    onSelectIssue: fn(),
    onMoveIssue: fn(),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const documentBody = within(canvasElement.ownerDocument.body);

    // A collapsed column keeps its header and hides its cards.
    await expect(canvas.queryByText("Archive unused billing fixtures")).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Expand Closed column" }));
    await expect(args.onToggleColumn).toHaveBeenCalledWith("closed");

    // Cards move without dragging, which touch screens and keyboards cannot do.
    await userEvent.click(canvas.getByRole("button", { name: "Move ALPHA-103" }));
    await userEvent.click(await documentBody.findByRole("menuitem", { name: "Move to In Progress" }));
    await expect(args.onMoveIssue).toHaveBeenCalledWith(expect.objectContaining({ id: "ALPHA-103" }), "in_progress");
    await expect(args.onSelectIssue).not.toHaveBeenCalled();

    await userEvent.click(canvas.getByRole("button", { name: /Refresh keyboard shortcut help copy/ }));
    await expect(args.onSelectIssue).toHaveBeenCalledWith(expect.objectContaining({ id: "ALPHA-103" }));
  },
};

export { Default as KanbanBoard };
