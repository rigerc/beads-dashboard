import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { ShortcutHelpDialog } from "../ShortcutHelpDialog";

const meta: Meta<typeof ShortcutHelpDialog> = {
  component: ShortcutHelpDialog,
  title: "beads-dashboard/components/ShortcutHelpDialog",
};

export default meta;
type Story = StoryObj<typeof ShortcutHelpDialog>;

const Default: Story = {
  args: {
    open: true,
    onOpenChange: fn(),
  },
  play: async ({ args, canvasElement }) => {
    const documentBody = within(canvasElement.ownerDocument.body);
    const dialog = await documentBody.findByRole("dialog", { name: "Keyboard shortcuts" });
    // The dialog fades in from zero opacity, so it is not visible the moment it appears.
    await waitFor(() => expect(dialog).toBeVisible());
    await expect(within(dialog).getByText("Next issue")).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await expect(args.onOpenChange).toHaveBeenCalled();
  },
};

export { Default as ShortcutHelpDialog };
