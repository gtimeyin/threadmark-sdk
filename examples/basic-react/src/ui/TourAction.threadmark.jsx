import { TourAction } from "./Labels.jsx";

export default {
  title: "Parcel/Tour action",
  component: TourAction,
  args: { children: "Take the tour" },
};

export const Ready = {
  args: { onClick: event => { event.currentTarget.dataset.started = "true"; } },
  async play({ canvasElement, step }) {
    await step("Start the tour", () => {
      const action = canvasElement.querySelector("button");
      if (action?.textContent !== "Take the tour") throw Error("Missing tour action");
      delete action.dataset.started;
      action.click();
      if (!action.dataset.started) throw Error("The tour did not start");
    });
  },
};
export const Unavailable = { args: { disabled: true, children: "Tour unavailable" } };
