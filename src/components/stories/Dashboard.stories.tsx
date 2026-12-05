import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, within } from "storybook/test";

import { dashboardStoryFixtures } from "@/stories/dashboardStoryFixtures";
import { Dashboard } from "../Dashboard";

const meta: Meta<typeof Dashboard> = {
  component: Dashboard,
  title: "beads-dashboard/components/Dashboard",
  parameters: {
    layout: "fullscreen",
  },
  args: {
    projects: dashboardStoryFixtures.projects,
    issues: dashboardStoryFixtures.issues,
    onSelectIssue: fn(),
    onSelectProject: fn(),
    onShowIssues: fn(),
    onProjectsChanged: async () => {},
  },
};

export default meta;
type Story = StoryObj<typeof Dashboard>;

export const Default: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);

    await userEvent.click(canvas.getByRole("button", { name: "Overdue: 1" }));
    await expect(args.onShowIssues).toHaveBeenLastCalledWith("overdue");

    const attention = within(canvas.getByRole("region", { name: "Needs attention" }));
    await expect(attention.getByText("Ship billing API pagination")).toBeVisible();
    await expect(attention.getByText("Overdue")).toBeVisible();

    const ready = within(canvas.getByRole("region", { name: "Ready to pick up" }));
    await userEvent.click(ready.getByRole("button", { name: /Refresh keyboard shortcut help copy/i }));
    await expect(args.onSelectIssue).toHaveBeenCalledWith(expect.objectContaining({ id: "ALPHA-103" }));

    await userEvent.click(canvas.getByRole("button", { name: "View all: In progress" }));
    await expect(args.onShowIssues).toHaveBeenLastCalledWith("in_progress");

    const projects = within(canvas.getByRole("region", { name: "Projects" }));
    await userEvent.click(projects.getByRole("button", { name: /beta/i }));
    await expect(args.onSelectProject).toHaveBeenCalledWith("beta");
  },
};

export const Loading: Story = {
  args: { isLoading: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText("Loading dashboard...")).toBeVisible();
  },
};

export const NoProjects: Story = {
  args: { projects: [], issues: [] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.getByText("No projects yet")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Manage projects" })).toBeVisible();
  },
};

export const LoadError: Story = {
  args: { issues: [], hasLoadError: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.getByText("Couldn't load issues")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: /^Open: / })).not.toBeInTheDocument();
  },
};
