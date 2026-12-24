import React from "react";
import { createRoot } from "react-dom/client";
import { Threadmark, runDesignChecks } from "../../src/index.jsx";

const targets = [
  { id: "title", label: "Title", rules: { fontSize: ["18px", "20px"], fontWeight: "600" } },
  { id: "cta", label: "Subscribe", rules: {
    backgroundColor: "--brand", color: "#fff", padding: "8px 16px", borderRadius: "6px",
  } },
];
const scope = { projectKey: "sample", buildId: "first", ignoredSelectors: [".ignored"] };
const store = {
  loadBaseline: () => JSON.parse(localStorage.getItem("baseline")),
  saveBaseline: snapshot => {
    if (window.storageFailed) throw new Error("Storage unavailable");
    localStorage.setItem("baseline", JSON.stringify(snapshot));
  },
};
window.inspectDesign = overrides => runDesignChecks({ ...scope, targets, ...overrides });
const config = window.temporary ? { targets } : { targets, ...store };
createRoot(document.getElementById("root")).render(
  <Threadmark {...scope} reviewer={{ id: "reviewer", displayName: "Jo" }}
    designChecks={window.disabledChecks ? undefined : config} />,
);
