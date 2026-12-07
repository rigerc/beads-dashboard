import type { Meta, StoryObj } from "@storybook/react";
import { Tag } from "lucide-react";
import { expect, fn, userEvent, within } from "storybook/test";

import { IssueFilterMenu } from "../IssueFilterMenu";

const meta: Meta<typeof IssueFilterMenu> = {
  component: IssueFilterMenu,
  title: "beads-dashboard/components/IssueFilterMenu",
};

export default meta;
type Story = StoryObj<typeof IssueFilterMenu>;

const Default: Story = {
  args: {
    label: "Labels",
    icon: Tag,
    options: ["backend", "frontend"],
    selected: ["backend"],
    onChange: fn(),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const documentBody = within(canvasElement.ownerDocument.body);

    await userEvent.click(canvas.getByRole("button", { name: /Labels/ }));
    await userEvent.click(await documentBody.findByRole("menuitemcheckbox", { name: "frontend" }));
    await expect(args.onChange).toHaveBeenLastCalledWith(["backend", "frontend"]);

    await userEvent.click(documentBody.getByRole("menuitemcheckbox", { name: "backend" }));
    await expect(args.onChange).toHaveBeenLastCalledWith([]);
    await userEvent.keyboard("{Escape}");
  },
};

export { Default as IssueFilterMenu };
