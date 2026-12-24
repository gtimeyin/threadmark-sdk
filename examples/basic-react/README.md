# Basic React consumer fixture

This Vite app installs `threadmark-react` through a local file dependency and treats it like a normal third-party package. It is intentionally separate from Threadmark's prototype shell.

The page demonstrates:

- stable target IDs through `threadmarkTarget()`;
- gesture-first capture through element clicks, native text highlights, marquee selection, and additive <kbd>Command/Ctrl</kbd> + <kbd>Shift</kbd>-clicks;
- one universal comment field in a compact popover anchored to the current selection;
- host-supplied reviewer identity shown in the popover and persisted as feedback attribution;
- a privacy-filtered local snapshot preview when a drag ends over empty space;
- a **Sketch on a screenshot** tool that lets the reviewer select a screenshot area before opening markup tools;
- a live `onFeedbackCreate` log for the top-level `comment`, inferred `captureKind`, `selectedText`, and approved Blob evidence sidecars;
- consumer-owned IndexedDB persistence wired through `annotations`, `onFeedbackCreate`, `onFeedbackDelete`, and `onFeedbackClear`;
- a host-supplied page-version picker with feedback counts, unavailable history, simulated version switching, and explicit comment carry-forward;
- Loom-style video feedback, saved as a `recording` Blob with its timed steps;
- session replay (`sessionReplay`), which attaches a masked recording of the 30 seconds before each new comment;
- questions and polls, with votes stored next to each record by the example's own `onPollVote`;
- controls excluded by Threadmark's built-in sensitive-field policy;
- regions excluded with `data-threadmark-sensitive` and `data-threadmark-ignore`; and
- a consumer-defined `.analytics-internal` ignored selector.

## Run locally

Build the package first, then install and start the fixture:

```bash
cd ../../packages/react
npm run build

cd ../../examples/basic-react
npm install
npm run dev
```

Open `http://localhost:4174` and select **Review page**. Click one element or highlight native text to open its anchored comment popover. Drag across eligible elements to create a group, or hold <kbd>Command/Ctrl</kbd> + <kbd>Shift</kbd> and click individual elements before choosing **Comment**. Drag across empty space to create a region and inspect its privacy-filtered local snapshot; masked snapshots attach automatically when the comment is submitted. Choose **Sketch on a screenshot** from the feedback tools menu (or press <kbd>S</kbd>) and drag around the exact screenshot area. Releasing the drag opens markup immediately; draw on the crop and choose **Use screenshot** to approve that exact marked crop for attachment before continuing to the universal comment. There is no second screenshot-approval checkbox. Every annotation submits the same top-level `comment`; text feedback uses `captureKind: "text"` with the quote in `target.selectedText`, while sketch feedback uses `captureKind: "screenshot"`. Submitted metadata and approved evidence details appear at the bottom of the page.

Choose **Record a video** from the feedback tools menu (or press <kbd>V</kbd>) to record this tab with your voice and camera, or voice and cursor only. New comments show **Playback attached** with the moments before you opened the composer; remove it before posting if you don't want it. Switch the composer to **Question** or **Poll** to ask instead of comment, then vote in the saved thread.

The compact toolbar can be dragged by its grip. Its feedback tools menu holds Comment, Sketch on a screenshot, Record an interaction, and Record a video; **More actions** (⋯) holds pause, hide pins, copy, repair, and clear; and its Comments and Inbox icons open the side panel on saved comments or the Inbox, plus a Versions tab with the simulated deployments for this same route. Use <kbd>P</kbd> to pause or resume the page, <kbd>H</kbd> to hide or show pins, <kbd>Shift</kbd> + <kbd>C</kbd> to copy annotations, <kbd>X</kbd> to clear them, and <kbd>Escape</kbd> to close a menu, cancel, or exit. <kbd>Command/Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>F</kbd> toggles Review mode.

Added annotations remain as numbered markers after reload. Click a marker to reopen its discussion, edit the original comment, reply, or choose the visible delete action. Deletion first replaces the normal actions with an impact summary and final confirmation, then updates the consumer-owned IndexedDB store. Approved selected screenshot-area Blobs and exact text ranges restore through the SDK's controlled `annotations` prop. Reopened annotations offer **Copy link**, which adds the saved feedback ID to the URL and opens that exact comment after reload. Sensitive and ignored regions are masked before editing, unmarked PII is not detected automatically, and only callback-approved evidence is persisted by this example.

## Try design checks

1. Open **Feedback tools → Design checks**. The example checks seven rules on the page heading, Explore link, card title and Approve release button.
2. Choose **Save baseline**. The example stores the measurements in this browser for the current view.
3. Close the sheet, exit comment mode and select **Preview changed button** below the target cards. Reopen **Design checks** at the same window size.
4. The color and corner radius break the design rules. The regression test also catches the button growing from 48px to 60px.
5. Exit review, select **Restore original button** and run the checks again. All rules should pass and the layout should match the saved baseline.

## Agent review example

Open `/?agent-demo=1`, then **Review page → Ask Threadmark → Review this page**. Optional samples contain intentional heading, small-text and unnamed-control issues. This example uses local rules and IndexedDB, sending nothing to Cloud or a model provider. Generated discussions support normal replies and resolution.
