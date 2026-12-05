import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, within } from "storybook/test";

import { ProjectSortMenu } from "../ProjectSortMenu";

const meta: Meta<typeof ProjectSortMenu> = {
  component: ProjectSortMenu,
  title: "beads-dashboard/components/ProjectSortMenu",
};

export default meta;
type Story = StoryObj<typeof ProjectSortMenu>;

const Default: Story = {
  args: {
    sortOrder: "name-asc",
    onSortOrderChange: fn(),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const documentBody = within(canvasElement.ownerDocument.body);

    await userEvent.click(canvas.getByRole("button", { name: "Sort projects: Name (A–Z)" }));
    await userEvent.click(await documentBody.findByRole("menuitem", { name: "Most open issues" }));

    await expect(args.onSortOrderChange).toHaveBeenCalledWith("issues-desc");
  },
};

export { Default as ProjectSortMenu };
