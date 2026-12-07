import type { Meta, StoryObj } from "@storybook/react";
import { expect, userEvent, waitFor, within } from "storybook/test";

import { App } from "../App";
import { createMockDashboardApi, resetAppState } from "./createMockDashboardApi";
import { dashboardStoryFixtures } from "./dashboardStoryFixtures";

const meta: Meta<typeof App> = {
  component: App,
  title: "beads-dashboard/App",
  parameters: {
    layout: "fullscreen",
  },
};

export default meta;
type Story = StoryObj<typeof App>;

export const Default: Story = {
  play: async ({ canvasElement, mount }) => {
    const mockApi = createMockDashboardApi();
    const restoreFetch = mockApi.install();
    resetAppState();

    try {
      await mount();
      const canvas = within(canvasElement);
      const documentBody = within(canvasElement.ownerDocument.body);
      const sidebar = within(canvas.getByTestId("ProjectSidebar"));

      // The dashboard is the landing page; its counts open the matching issue list tab.
      const readyTile = await canvas.findByRole("button", { name: "Ready: 1" });
      await expect(canvas.queryByTestId("IssueList")).not.toBeInTheDocument();
      await userEvent.click(readyTile);

      const readyList = within(canvas.getByTestId("IssueList"));
      await expect(readyList.getByRole("button", { name: /Refresh keyboard shortcut help copy/i })).toBeVisible();
      await expect(readyList.queryByText("Investigate websocket reconnect failure")).not.toBeInTheDocument();
      // The address follows the view, so it can be reloaded or bookmarked.
      await expect(window.location.search).toContain("view=issues&status=ready");
      await userEvent.click(readyList.getByRole("button", { name: "Comfortable view" }));
      await userEvent.click(readyList.getByRole("button", { name: "Compact view" }));

      // Opening a project from its dashboard card, with the view mode kept across the visit.
      await userEvent.click(sidebar.getByRole("button", { name: /Dashboard/i }));
      const projects = within(await canvas.findByRole("region", { name: "Projects" }));
      await userEvent.click(projects.getByRole("button", { name: /alpha/i }));

      const alphaList = within(canvas.getByTestId("IssueList"));
      await waitFor(() => {
        expect(alphaList.getByRole("heading", { name: "alpha" })).toBeVisible();
        expect(alphaList.getByText("Investigate websocket reconnect failure")).toBeVisible();
      });
      await expect(alphaList.queryByText(/Reconnect logic drops pending updates/)).not.toBeInTheDocument();

      // Choosing All Projects twice must not leave the list loading.
      await userEvent.click(sidebar.getByRole("button", { name: /All Projects/i }));
      const issueList = within(canvas.getByTestId("IssueList"));
      await waitFor(() => {
        expect(issueList.getByText("Ship billing API pagination")).toBeVisible();
      });
      await userEvent.click(sidebar.getByRole("button", { name: /All Projects/i }));
      await expect(issueList.getByText("Ship billing API pagination")).toBeVisible();
      await expect(issueList.queryByText("Loading issues...")).not.toBeInTheDocument();

      await userEvent.click(sidebar.getByRole("button", { name: /beta/i }));
      await waitFor(() => {
        expect(issueList.getByRole("heading", { name: "beta" })).toBeVisible();
      });

      await userEvent.click(issueList.getByRole("button", { name: /Ship billing API pagination/i }));
      await expect(documentBody.getByRole("dialog", { name: /Ship billing API pagination/i })).toBeVisible();

      await userEvent.click(documentBody.getByRole("heading", { name: /Ship billing API pagination/i }));
      const titleInput = documentBody.getByDisplayValue("Ship billing API pagination");
      await userEvent.clear(titleInput);
      await userEvent.type(titleInput, "Ship billing API pagination v2{enter}");

      await waitFor(() => {
        expect(documentBody.getByRole("heading", { name: /Ship billing API pagination v2/i })).toBeVisible();
      });

      // Back closes the panel and Forward reopens it.
      await expect(window.location.search).toContain("issue=BETA-201");
      window.history.back();
      await waitFor(() => expect(documentBody.queryByRole("dialog")).not.toBeInTheDocument());
      window.history.forward();
      await waitFor(() =>
        expect(documentBody.getByRole("dialog", { name: /Ship billing API pagination v2/i })).toBeVisible(),
      );

      // A change made elsewhere arrives over the socket and updates the open panel and the list.
      mockApi.editIssueExternally("BETA-201", { title: "Ship billing API cursors" });
      await waitFor(() =>
        expect(documentBody.getByRole("dialog", { name: /Ship billing API cursors/i })).toBeVisible(),
      );

      // Number keys change the status, and the change can be undone from the notification.
      await userEvent.keyboard("3");
      await userEvent.click(await documentBody.findByRole("button", { name: "Undo" }));
      await waitFor(() => expect(mockApi.getIssues().find((issue) => issue.id === "BETA-201")?.status).toBe("blocked"));
      // Using the notification must not dismiss the panel behind it.
      await expect(documentBody.getByRole("dialog", { name: /Ship billing API cursors/i })).toBeVisible();

      await userEvent.keyboard("{Escape}");
      await waitFor(() => expect(documentBody.queryByRole("dialog")).not.toBeInTheDocument());
      await expect(window.location.search).not.toContain("issue=");

      await userEvent.keyboard("?");
      await expect(await documentBody.findByRole("dialog", { name: "Keyboard shortcuts" })).toBeInTheDocument();
      await userEvent.keyboard("{Escape}");
      await waitFor(() => expect(documentBody.queryByRole("dialog")).not.toBeInTheDocument());
    } finally {
      restoreFetch();
    }
  },
};

/** A bookmarked address restores the project, filters and open issue. */
export const Bookmark: Story = {
  play: async ({ canvasElement, mount }) => {
    const mockApi = createMockDashboardApi();
    const restoreFetch = mockApi.install();
    resetAppState();
    const url = new URL(window.location.href);
    for (const [name, value] of new URLSearchParams("view=issues&project=alpha&q=hydration&issue=ALPHA-102")) {
      url.searchParams.set(name, value);
    }
    window.history.replaceState(null, "", url);
    window.dispatchEvent(new PopStateEvent("popstate"));

    try {
      await mount();
      const canvas = within(canvasElement);
      const documentBody = within(canvasElement.ownerDocument.body);

      const dialog = await documentBody.findByRole("dialog", { name: /Optimize issue hydration/i });
      await waitFor(() => expect(dialog).toBeVisible());
      await userEvent.keyboard("{Escape}");
      await waitFor(() => expect(documentBody.queryByRole("dialog")).not.toBeInTheDocument());

      const list = within(canvas.getByTestId("IssueList"));
      await expect(list.getByRole("heading", { name: "alpha" })).toBeVisible();
      await expect(list.getByPlaceholderText("Search issues...")).toHaveValue("hydration");
      await expect(list.queryByText("Investigate websocket reconnect failure")).not.toBeInTheDocument();
    } finally {
      restoreFetch();
    }
  },
};

export const AddChildFromDashboard: Story = {
  play: async ({ canvasElement, mount }) => {
    const mockApi = createMockDashboardApi({ issues: dashboardStoryFixtures.epicIssues });
    const restoreFetch = mockApi.install();
    resetAppState();

    try {
      await mount();
      const canvas = within(canvasElement);
      const documentBody = within(canvasElement.ownerDocument.body);

      const recent = within(await canvas.findByRole("region", { name: "Recently updated" }));
      await userEvent.click(recent.getByRole("button", { name: /Ship the release notes epic/i }));
      await userEvent.click(await documentBody.findByRole("button", { name: "Add child" }));

      const createDialog = await documentBody.findByRole("dialog", { name: "Create Child Issue" });
      // The dialog fades in from zero opacity, so it is not visible the moment it appears.
      await waitFor(() => expect(createDialog).toBeVisible());
      await expect(canvas.getByTestId("IssueList")).toBeInTheDocument();
    } finally {
      restoreFetch();
    }
  },
};
