import "./PublishAction.js";

export default {
  title: "Release actions/Publish",
  component: "publish-action",
};

export const Ready = {
  args: { label: "Publish update" },
  async play({ canvasElement, step }) {
    await step("Publish", async () => {
      const button = canvasElement.querySelector("publish-action").shadowRoot.querySelector("button");
      button.click();
      await new Promise(requestAnimationFrame);
      if (button.textContent.trim() !== "Published") throw Error("Unexpected result after publish");
    });
  },
};
