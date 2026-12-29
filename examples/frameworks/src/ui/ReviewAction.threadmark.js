import ReviewAction from "./ReviewAction.vue";

export default {
  title: "Release actions/Review",
  component: ReviewAction,
};

export const Ready = {
  args: { label: "Review invoice", count: 2 },
  render: args => ({ components: { ReviewAction }, setup: () => ({ args }), template: '<ReviewAction v-bind="args" />' }),
  async play({ canvasElement, step }) {
    await step("Review", async () => {
      const button = canvasElement.querySelector("button");
      button.click();
      await new Promise(requestAnimationFrame);
      if (button.textContent.trim() !== "Reviewed · 2") throw Error("Unexpected result after review");
    });
  },
};
