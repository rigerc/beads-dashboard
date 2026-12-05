import type { Meta, StoryObj } from "@storybook/react";
import { expect, userEvent, waitFor, within } from "storybook/test";

import { App } from "../App";
import { createMockDashboardApi } from "./createMockDashboardApi";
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
    } finally {
      restoreFetch();
    }
  },
};

export const AddChildFromDashboard: Story = {
  play: async ({ canvasElement, mount }) => {
    const mockApi = createMockDashboardApi({ issues: dashboardStoryFixtures.epicIssues });
    const restoreFetch = mockApi.install();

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
