import TaskCounter from "./TaskCounter.svelte";

export default {
  title: "Release actions/Add task",
  component: TaskCounter,
};

export const Ready = {
  args: { label: "Add task", count: 2 },
  render: props => ({ Component: TaskCounter, props }),
  async play({ canvasElement, step }) {
    await step("Add task", async () => {
      const button = canvasElement.querySelector("button");
      button.click();
      await new Promise(requestAnimationFrame);
      if (button.textContent.trim() !== "Add task · 3") throw Error("Unexpected result after add task");
    });
  },
};
