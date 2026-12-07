import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { COLLAPSED_EPIC_EXPANSION } from "@/lib/epicExpansion";
import { buildIssueListModel, DEFAULT_ISSUE_FILTERS } from "@/lib/issueListView";
import { dashboardStoryFixtures } from "@/stories/dashboardStoryFixtures";
import { KanbanBoard as KanbanBoardComponent } from "../KanbanBoard";

const { columns } = buildIssueListModel({
  issues: dashboardStoryFixtures.issues,
  filters: DEFAULT_ISSUE_FILTERS,
  viewMode: "kanban",
});

const meta: Meta<typeof KanbanBoardComponent> = {
  component: KanbanBoardComponent,
  title: "beads-dashboard/components/KanbanBoard",
  parameters: {
    layout: "fullscreen",
  },
};

export default meta;
type Story = StoryObj<typeof KanbanBoardComponent>;

export const KanbanBoard: Story = {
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
    const writeText = fn();
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });

    // A collapsed column keeps its header and hides its cards.
    await expect(canvas.queryByText("Archive unused billing fixtures")).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Expand Closed column" }));
    await expect(args.onToggleColumn).toHaveBeenCalledWith("closed");

    // Cards copy their ID from the trailing menu, and the item does not open the card.
    await userEvent.click(canvas.getByRole("button", { name: "Actions for ALPHA-103" }));
    await userEvent.click(await documentBody.findByRole("menuitem", { name: "Copy ID" }));
    await expect(writeText).toHaveBeenCalledWith("ALPHA-103");
    await expect(args.onSelectIssue).not.toHaveBeenCalled();

    // Cards move without dragging, which touch screens and keyboards cannot do.
    await userEvent.click(canvas.getByRole("button", { name: "Actions for ALPHA-103" }));
    await userEvent.click(await documentBody.findByRole("menuitem", { name: "Move to In Progress" }));
    await expect(args.onMoveIssue).toHaveBeenCalledWith(expect.objectContaining({ id: "ALPHA-103" }), "in_progress");
    await expect(args.onSelectIssue).not.toHaveBeenCalled();

    await userEvent.click(canvas.getByRole("button", { name: /Refresh keyboard shortcut help copy/ }));
    await expect(args.onSelectIssue).toHaveBeenCalledWith(expect.objectContaining({ id: "ALPHA-103" }));
  },
};

export const ReadOnly: Story = {
  args: {
    ...KanbanBoard.args,
    onMoveIssue: undefined,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const documentBody = within(canvasElement.ownerDocument.body);

    await userEvent.click(canvas.getByRole("button", { name: "Actions for ALPHA-103" }));
    const copyItem = await documentBody.findByRole("menuitem", { name: "Copy ID" });
    await waitFor(() => expect(copyItem).toBeVisible());
    await expect(documentBody.queryByRole("menuitem", { name: /Move to/ })).not.toBeInTheDocument();
  },
};
