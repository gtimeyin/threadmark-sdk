import { ApprovalAction } from "./approve.component";

export default {
  title: "Release actions/Approve",
  component: ApprovalAction,
};

export const Ready = {
  args: { label: "Approve invoice", count: 2 },
  render: props => ({ props, template: '<review-approval [label]="label" [count]="count"></review-approval>' }),
  async play({ canvasElement, step }) {
    await step("Approve", async () => {
      const button = canvasElement.querySelector("button");
      button.click();
      await new Promise(requestAnimationFrame);
      if (button.textContent.trim() !== "Approved · 2") throw Error("Unexpected result after approve");
    });
  },
};
