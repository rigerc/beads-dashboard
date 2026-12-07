import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { notifyError, notifyUndoable, toastManager } from "@/lib/toasts";
import { Toaster } from "../Toaster";

const meta: Meta<typeof Toaster> = {
  title: "beads-dashboard/components/ui/Toaster",
  component: Toaster,
};

export default meta;
type Story = StoryObj<typeof Toaster>;

const Default: Story = {
  play: async ({ canvasElement }) => {
    const documentBody = within(canvasElement.ownerDocument.body);
    const retry = fn();
    const undo = fn();

    notifyError("Couldn't save ALPHA-101", new Error("bd is not available"), { onRetry: retry });
    // The text also reaches a visually hidden live region, so match every copy.
    await expect((await documentBody.findAllByText("bd is not available")).length).toBeGreaterThan(0);
    // An error toast stays out of the accessibility tree until focused; its announcement is separate.
    await userEvent.click(documentBody.getByRole("button", { name: "Retry", hidden: true }));
    await expect(retry).toHaveBeenCalledTimes(1);

    notifyUndoable("ALPHA-101 marked closed", undo);
    await userEvent.click(await documentBody.findByRole("button", { name: "Undo" }));
    await expect(undo).toHaveBeenCalledTimes(1);

    toastManager.close();
    await waitFor(() => expect(documentBody.queryByText("ALPHA-101 marked closed")).not.toBeInTheDocument());
  },
};

export { Default as Toaster };
