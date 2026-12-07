import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, within } from "storybook/test";

import { IssueSortMenu } from "../IssueSortMenu";

const meta: Meta<typeof IssueSortMenu> = {
  component: IssueSortMenu,
  title: "beads-dashboard/components/IssueSortMenu",
};

export default meta;
type Story = StoryObj<typeof IssueSortMenu>;

const Default: Story = {
  args: {
    sort: "default",
    onSortChange: fn(),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const documentBody = within(canvasElement.ownerDocument.body);

    await userEvent.click(canvas.getByRole("button", { name: "Sort issues: Priority" }));
    await userEvent.click(await documentBody.findByRole("menuitem", { name: "Due date" }));

    await expect(args.onSortChange).toHaveBeenCalledWith("due");
  },
};

export { Default as IssueSortMenu };
