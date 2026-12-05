import type { Meta, StoryObj } from "@storybook/react";
import { expect, waitFor, within } from "storybook/test";

import { ProjectIcon } from "../ProjectIcon";

const meta: Meta<typeof ProjectIcon> = {
  component: ProjectIcon,
  title: "beads-dashboard/components/ProjectIcon",
};

export default meta;
type Story = StoryObj<typeof ProjectIcon>;

const SAMPLE_ICON_URL = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#d97706"/></svg>',
)}`;

function findIconImage(canvasElement: HTMLElement): HTMLImageElement | null {
  return within(canvasElement).getByTestId("ProjectIcon").querySelector("img");
}

export const WithIcon: Story = {
  args: {
    name: "skn",
    iconUrl: SAMPLE_ICON_URL,
  },
  play: async ({ canvasElement }) => {
    await expect(findIconImage(canvasElement)?.getAttribute("src")).toBe(SAMPLE_ICON_URL);
    await expect(within(canvasElement).queryByText("S")).toBeNull();
  },
};

export const LetterTile: Story = {
  args: {
    name: "kglint",
    iconUrl: null,
  },
  play: async ({ canvasElement }) => {
    await expect(findIconImage(canvasElement)).toBeNull();
    await expect(within(canvasElement).getByText("K")).toBeInTheDocument();
  },
};

export const BrokenIconFallsBack: Story = {
  args: {
    name: "nori",
    iconUrl: "data:image/png;base64,bm90IGFuIGltYWdl",
  },
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      expect(within(canvasElement).getByText("N")).toBeInTheDocument();
    });
    await expect(findIconImage(canvasElement)).toBeNull();
  },
};
