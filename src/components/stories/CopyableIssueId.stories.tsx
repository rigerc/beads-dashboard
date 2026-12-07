import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, within } from "storybook/test";

import { CopyableIssueId } from "../CopyableIssueId";

const meta: Meta<typeof CopyableIssueId> = {
  component: CopyableIssueId,
  title: "beads-dashboard/components/CopyableIssueId",
};

export default meta;
type Story = StoryObj<typeof CopyableIssueId>;

const Default: Story = {
  args: {
    id: "ALPHA-101",
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const writeText = fn();
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });

    await userEvent.click(canvas.getByRole("button", { name: "Copy ALPHA-101" }));

    await expect(writeText).toHaveBeenCalledWith("ALPHA-101");
    await expect(canvas.getByText("ALPHA-101")).toBeVisible();
  },
};

export { Default as CopyableIssueId };
