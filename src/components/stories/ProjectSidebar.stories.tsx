import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { createMockDashboardApi } from "@/stories/createMockDashboardApi";
import { dashboardStoryFixtures } from "@/stories/dashboardStoryFixtures";
import { ProjectSidebar } from "../ProjectSidebar";

const meta: Meta<typeof ProjectSidebar> = {
  component: ProjectSidebar,
  title: "beads-dashboard/components/ProjectSidebar",
  parameters: {
    layout: "fullscreen",
  },
};

export default meta;
type Story = StoryObj<typeof ProjectSidebar>;

export const Default: Story = {
  args: {
    projects: dashboardStoryFixtures.projects,
    selectedProject: null,
    onSelectProject: fn(),
    isDashboardActive: false,
    onShowDashboard: fn(),
    onRefresh: fn(),
    onProjectsChanged: async () => {},
  },
  play: async ({ args, canvasElement, mount }) => {
    const mockApi = createMockDashboardApi();
    const restoreFetch = mockApi.install();

    try {
      await mount();
      const canvas = within(canvasElement);

      await waitFor(() => {
        expect(canvas.queryByText("Loading stats...")).not.toBeInTheDocument();
      });

      const refreshButton = canvas.getByRole("button", { name: /Refresh projects/i });
      await userEvent.click(refreshButton);
      await expect(args.onRefresh).toHaveBeenCalledTimes(1);

      const sidebar = canvas.getByTestId("ProjectSidebar");
      const resizeHandle = canvas.getByRole("separator", { name: /Resize sidebar/i });

      resizeHandle.focus();
      await userEvent.keyboard("{ArrowRight}");

      await waitFor(() => {
        expect(sidebar).toHaveStyle({ width: "272px" });
        expect(resizeHandle).toHaveAttribute("aria-valuenow", "272");
      });

      await userEvent.click(canvas.getByRole("button", { name: /Statistics/i }));
      await expect(canvas.getByText("1 Overdue")).toBeVisible();

      await userEvent.click(canvas.getByRole("button", { name: /beta/i }));
      await userEvent.click(canvas.getByRole("button", { name: /All Projects/i }));

      await expect(args.onSelectProject).toHaveBeenNthCalledWith(1, "beta");
      await expect(args.onSelectProject).toHaveBeenNthCalledWith(2, null);

      await userEvent.click(canvas.getByRole("button", { name: /Dashboard/i }));
      await expect(args.onShowDashboard).toHaveBeenCalledTimes(1);
    } finally {
      restoreFetch();
    }
  },
};

// Content of the mobile navigation sheet: same projects and actions, no resizable column.
export const SheetLayout: Story = {
  args: {
    layout: "sheet",
    projects: dashboardStoryFixtures.projects,
    selectedProject: null,
    onSelectProject: fn(),
    isDashboardActive: false,
    onShowDashboard: fn(),
    onRefresh: fn(),
    onProjectsChanged: async () => {},
  },
  play: async ({ args, canvasElement, mount }) => {
    const mockApi = createMockDashboardApi();
    const restoreFetch = mockApi.install();

    try {
      await mount();
      const canvas = within(canvasElement);

      await waitFor(() => {
        expect(canvas.queryByText("Loading stats...")).not.toBeInTheDocument();
      });

      await expect(canvas.getByTestId("ProjectSidebar")).toBeVisible();
      await expect(canvas.queryByRole("separator", { name: /Resize sidebar/i })).not.toBeInTheDocument();

      await userEvent.click(canvas.getByRole("button", { name: /beta/i }));
      await expect(args.onSelectProject).toHaveBeenCalledWith("beta");
    } finally {
      restoreFetch();
    }
  },
};

function projectOrder(canvasElement: HTMLElement): string[] {
  return within(canvasElement)
    .getAllByRole("button")
    // Leave out the project icon, whose letter tile would otherwise prefix the name.
    .map((button) => {
      const iconText = within(button).queryByTestId("ProjectIcon")?.textContent ?? "";
      return (button.textContent ?? "").slice(iconText.length);
    })
    .filter((text) => /^(alpha|beta|gamma)/.test(text))
    .map((text) => text.replace(/[0-9].*$/, "").replace(/open$/, "").trim());
}

// gamma changed most recently, then alpha; beta has no recorded change and sorts last under "Recently changed".
const LAST_UPDATED_AT_BY_PROJECT: Record<string, string | undefined> = {
  alpha: "2026-03-02T09:00:00Z",
  gamma: "2026-03-03T09:00:00Z",
};

export const SortedProjects: Story = {
  args: {
    projects: dashboardStoryFixtures.projects.map((project) => ({
      ...project,
      lastUpdatedAt: LAST_UPDATED_AT_BY_PROJECT[project.name],
    })),
    selectedProject: null,
    onSelectProject: fn(),
    isDashboardActive: false,
    onShowDashboard: fn(),
    onRefresh: fn(),
    onProjectsChanged: async () => {},
  },
  play: async ({ canvasElement, mount }) => {
    const mockApi = createMockDashboardApi();
    const restoreFetch = mockApi.install();
    const documentBody = within(canvasElement.ownerDocument.body);

    async function chooseSortOrder(label: string): Promise<void> {
      await userEvent.click(within(canvasElement).getByRole("button", { name: /^Sort projects:/ }));
      await userEvent.click(await documentBody.findByRole("menuitem", { name: label }));
    }

    try {
      await mount();

      await chooseSortOrder("Name (Z–A)");
      await waitFor(() => {
        expect(projectOrder(canvasElement)).toEqual(["gamma", "beta", "alpha"]);
      });

      // alpha has 3 open issues; beta and gamma tie at 1 and fall back to name order.
      await chooseSortOrder("Most open issues");
      await waitFor(() => {
        expect(projectOrder(canvasElement)).toEqual(["alpha", "beta", "gamma"]);
      });
      await expect(window.localStorage.getItem("projectSortOrder")).toBe("issues-desc");

      await chooseSortOrder("Recently changed");
      await waitFor(() => {
        expect(projectOrder(canvasElement)).toEqual(["gamma", "alpha", "beta"]);
      });
      await expect(window.localStorage.getItem("projectSortOrder")).toBe("updated-desc");
    } finally {
      await chooseSortOrder("Name (A–Z)");
      restoreFetch();
    }
  },
};
