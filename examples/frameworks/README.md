# Component previews across frameworks

This workspace exercises the design-system CLI with four native components and their real consumers. Automatic previews infer props from application markup. Separate Threadmark stories and MDX guides exercise the same components without Storybook or React installed in this workspace. The project is a component library example. Use Threadmark's preview command to supply the appropriate Vite plugins.

From the repository root after installing the workspaces and building the SDK, run

```sh
node packages/react/bin/threadmark.mjs components preview --root examples/frameworks --write-stories
```

| Component | Source | Try it |
| --- | --- | --- |
| ReviewAction | Vue 3 single-file component | Change the tone, then press the action to mark it reviewed |
| TaskCounter | Svelte 5 with typed runes | Change the starting count and add a task |
| ApprovalAction | Angular 20 standalone component with an external template and stylesheet | Toggle disabled, then approve the release |
| PublishAction | Web Component with an open shadow root | Edit the label, then press the button to publish locally |

The actions only change local component state. Changing the controls remounts a component. **Docs** shows markup, props and source usage. Save a variant and select **Export JSON** to replay it with `components check --variants`.

Select **Stories** to run the play tests and **Docs** for live MDX. Save a variant and choose **Save as story** to inspect generated code. The default creates a `.threadmark.js` module. Choose **Use Storybook CSF** for a `.stories.js` export. To include those exports alongside Threadmark stories, add `--storybook` to scan, preview, build or `check --stories`. Files are created only after confirmation. Use `--no-setup` to preview automatic inference in isolation.

For a versioned static library or automated checks use

```sh
node packages/react/bin/threadmark.mjs components build --root examples/frameworks --out dist/frameworks --version v1
node packages/react/bin/threadmark.mjs components check --root examples/frameworks --stories --a11y
node packages/react/bin/threadmark.mjs components check --root examples/frameworks --browser chromium,firefox,webkit --a11y
```

The check requires Playwright's Chromium, Firefox and WebKit binaries.
