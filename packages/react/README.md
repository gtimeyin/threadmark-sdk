# `threadmark-react`

An isolated, in-page review overlay for collecting structured feedback on live product UI. Threadmark lets a reviewer click an element, highlight native text, drag across eligible elements for grouped feedback, drag across empty space for region evidence, or select and mark up a privacy-filtered screenshot area before returning a normalized payload to the host application.

> **Beta:** This package captures feedback in the page and hands it to your app through callbacks. It makes no network requests and saves nothing by itself: storage, screenshot upload, sign-in and notifications are yours to provide (see [Setting up your own storage](#setting-up-your-own-storage)). To use Threadmark Cloud instead of your own backend, see [SDK, your backend, or Cloud](#sdk-your-backend-or-cloud).

## Mount feedback in any framework

React apps can continue using `<Threadmark />`. To add feedback to Vue, Svelte, Angular, Web Components or plain JavaScript, import the standalone entry in the browser. It includes a private React renderer for the same Shadow DOM overlay. Your application doesn't need a React installation, React types or Storybook. Load the entry only where review is enabled.

```js
import { mountThreadmark } from "threadmark-react/overlay";

const review = mountThreadmark({
  projectKey: "my-public-project-key",
  environment: "local",
  onFeedbackCreate(feedback, context) {
    // Hand feedback and evidence to your own storage here.
  },
});
review.update({ route: "/orders" });
// When the app root is destroyed
review.unmount();
```

Mount once at the application root. Pass the same options and callbacks as `ThreadmarkProps`. Updates merge with existing options. Unmounting twice is safe. Production stays disabled. Preview and staging require explicit activation and an allowed hostname.

| App | Mount | Cleanup |
| --- | --- | --- |
| Vue | `onMounted(() => { review = mountThreadmark(options) })` | `onUnmounted(() => review?.unmount())` |
| Svelte | `onMount(() => mountThreadmark(options).unmount)` | Svelte calls the returned function |
| Angular | Call `mountThreadmark(options)` in `afterNextRender` and retain the handle | Call `review?.unmount()` in `ngOnDestroy` |
| Web Components | Set `this.review = mountThreadmark(options)` in the app shell's `connectedCallback` | Call `this.review?.unmount()` in `disconnectedCallback` |

## SDK, your backend, or Cloud

This package is the capture layer. Everything that involves other people needs a backend, either yours or Threadmark Cloud.

| | Works with just this package | Needs your backend (props and callbacks) | With Threadmark Cloud |
| --- | --- | --- | --- |
| Comment on elements, text, areas, several elements | Yes, but gone on reload | `annotations`, `onFeedbackCreate`, `onFeedbackDelete`, `onFeedbackClear` | Yes |
| Screenshots, sketches, interaction traces, video, session replay | Captured in the page, handed to you | Store the files | Yes |
| Tours, Copy as Markdown, keyboard shortcuts, built-in page checks | Yes | — | Yes |
| Threads, replies, resolve, deep links that last | Only while the page is open | Persist and hydrate the records | Yes |
| Polls, reactions, @mentions that notify | — | `onPollVote`, `onReactionChange`, `reviewers` | Polls and mentions |
| Inbox | — | `notifications`, `onNotificationsRead` | Yes |
| Share, You, Your settings | — | `members`, `onInvite`, `onMemberChange`, `onReviewerChange`… | Not yet |
| Next steps | — | `nextSteps`, `onNextStepDone` | Yes, written by AI |
| Surveys, AI review, Ask AI, presence, page versions | — | `surveys`, `onAiReview`, `onAskAi`, `presence`, `pageVersions` (your own model for AI) | Not yet |

Ways to use Threadmark Cloud, in order:

1. **Script tag** from your project in the Cloud dashboard: no code, works on any site you can edit.
2. **This package with `@threadmark/cloud`** for React apps: it supplies the storage, Inbox and Next steps props from your Cloud project. See its README.
3. **The Chrome extension** for reviewing sites you can't change.

In development, Threadmark logs once which of these features are switched on and what each still needs.

## Install

```bash
npm install -D threadmark-react@beta
```

Always install with `@beta`. Releases are published under the `beta` tag.

React and React DOM 18.2 or 19 are peer dependencies.

## Quick start

Mount one `Threadmark` instance near the root of the application:

```jsx
import { Threadmark, threadmarkTarget } from "threadmark-react";

export function App() {
  return (
    <>
      <main>
        <h1 {...threadmarkTarget("marketing-hero-title")}>
          Move work forward, faster.
        </h1>
      </main>

      <Threadmark
        projectKey="pk_public_project_identifier"
        reviewer={{ id: "user_42", displayName: "Emily R." }}
        environment="local"
        buildId="marketing-site-2026-08-12"
        onFeedbackCreate={(feedback, context) => {
          console.log("Threadmark feedback", feedback);
          console.log("In-memory evidence blobs", context.evidence);
        }}
      />
    </>
  );
}
```

On a local hostname, Threadmark shows the **Bar**, a small dark bar at the bottom of the page. It is the same bar you comment with: a grip, **Tools**, **⋯ More**, then **Comments** with the comment count (its badge turns Lime when something is new) and **Inbox** with the unread count when the host passes `notifications`, and a dot to shrink it. Choosing a tool or a More item starts commenting with that menu open. Click Comments, or press <kbd>Command/Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>F</kbd>, to open the review; screen readers hear what is waiting (new comments, questions, offline) in its name. The Bar can be dragged to one of six spots, shrunk to a dot (<kbd>Command/Ctrl</kbd> + <kbd>.</kbd>) or hidden on a page; those choices are saved per browser.

## Setting up your own storage

The quick-start callback above only logs feedback. Threadmark does **not** include a database, create tables, or save comments automatically. For reviews and comments that survive reloads and can be shared with your team, connect the SDK to storage owned by your application. The local [basic React example](../../examples/basic-react/README.md) uses IndexedDB, which stays in one browser and is useful for trying the SDK without a server.

1. **Create storage in your backend.** Use your existing database or provision one with a provider you control. Store each annotation under its `projectKey` and `id`, with its `route` and the **entire** `feedback` JSON. The original comment and `replies[]` live in that feedback record; edits, replies, resolution changes, and repins update the same record. For example, a PostgreSQL starting table is:

   ```sql
   CREATE TABLE review_annotations (
     project_key text NOT NULL,
     id text NOT NULL,
     route text NOT NULL,
     feedback jsonb NOT NULL,
     PRIMARY KEY (project_key, id)
   );
   CREATE INDEX review_annotations_project_route
     ON review_annotations (project_key, route);
   ```

   If your application has workspaces or review sessions, add those IDs to the table and use them in every authorization check and query. Keep database credentials on the server, never in React props or browser code.

2. **Create private screenshot storage.** `feedback.evidence` contains image metadata, while `context.evidence` contains `{ id, blob }` pairs with the actual screenshot bytes. Put the Blobs in private object or file storage keyed by project, feedback ID, and evidence ID. Record their storage keys alongside the annotation. On reads, fetch only evidence the signed-in reviewer may access and return it as `context.evidence`; storing only the JSON loses screenshot previews after reload.

3. **Add authenticated API operations.** Your server needs to list authorized annotations, upsert a whole annotation, delete one annotation and its evidence, and clear only the authorized records passed by the SDK. On every request, derive the reviewer identity and project access from your session, validate the submitted record, and scope reads and writes to that project. Do not trust a browser-supplied `projectKey`, author, or annotation ID as proof of access.

4. **Wire the SDK to those operations.** Load `{ feedback, context }` records into `annotations` when the page opens, and keep the array current after writes. `onFeedbackCreate` runs for new comments, edits, replies, and other thread changes; upsert the complete record. Connect `onFeedbackDelete` and `onFeedbackClear` to your delete operations. Await the server response so a failed save stays visible as a failure to the reviewer. The [persistence example below](#persist-and-restore-annotations) shows the callback shape; replace its `reviewStore` with your authenticated API client.

5. **Verify with two signed-in reviewers.** Post a comment with a screenshot, reload, add a reply, and confirm both reviewers can see the same thread. Then verify that a reviewer outside the project cannot list, edit, or fetch its screenshot. This checks both persistence and the access boundary.

If you'd rather not run this yourself, use Threadmark Cloud: add the script tag from your dashboard, or keep this package and add `@threadmark/cloud` for hosted storage, sign-in and notifications (see [SDK, your backend, or Cloud](#sdk-your-backend-or-cloud)).

## Gesture-first annotations

- Click an eligible element to open its anchored comment popover without activating the host control. Keyboard reviewers can focus an element and press Enter or Space.
- Highlight page text with the browser's native text selection to annotate the exact quote.
- Drag a marquee across eligible elements to collect them into one ordered group of up to 20 targets. If the marquee contains no eligible element, the same drag creates a viewport-clamped region and a privacy-filtered local snapshot preview.
- Hold <kbd>Command/Ctrl</kbd> + <kbd>Shift</kbd> while clicking to add or remove individual elements from an ordered group. Once at least two elements are selected, choose **Comment** on the Bar.
- Choose **Sketch on a screenshot** from the feedback tools menu and drag around the exact area. Releasing the drag opens that crop directly in the in-page markup tools—there is no separate capture confirmation. Automatic snapshot masking remains part of the capture pipeline, while crop adjustment and reviewer-facing Privacy controls are deferred. **Comment ↵** on the Capture bar finishes the markup and approves that exact crop for attachment; the comment popover does not add a second approval checkbox.
- Choose **Record an interaction**, use the page normally, then stop the recording. Threadmark captures a bounded, structured trace of clicks, safe input-change markers, command keys, scrolls, submissions, and same-document navigation. The trace can be played inside the standard comment popover and restored after reload; input values and printable keystrokes are never recorded.
- Choose **Record a video** for a Loom-style walkthrough. See [Video feedback](#video-feedback).

Threadmark derives `captureKind` from the gesture or Pencil action instead of asking the reviewer to classify feedback. Every annotation starts with one required, top-level `comment` string. Reopened annotations present that comment as the start of a discussion and may include author-attributed `replies[]`.

## Video feedback

**Record a video** replaces a separate Loom link with a recording that lives on the annotation:

1. An in-page setup card previews the camera and lets the reviewer pick a camera and microphone, turn either off, and choose what to record.
2. **This tab** records the current tab with `getDisplayMedia` (the browser asks for confirmation) plus the microphone. The camera appears as a draggable bubble on the page, so it is part of the recording. A cursor halo and click ripples make pointer movement unmistakable in the video.
3. **Voice + cursor** records the microphone (and camera, when on) without screen pixels. It is the automatic fallback when tab capture is unavailable, such as on phones or when the reviewer declines sharing. Saved recordings offer **Replay on page**, which moves a ghost cursor carrying the reviewer's camera or initials along the recorded path over the live page and follows the recorded scroll. Nothing on the page is clicked or changed.
4. A floating recorder shows the elapsed time against the limit (5 minutes by default) with blur, draw, pause, restart, discard, and stop. Restart and discard ask for confirmation, and <kbd>Escape</kbd> and other Threadmark shortcuts pass through to the host page while recording, so a walkthrough is never lost by accident.
5. Stopping opens the usual comment popover with the recording and a timed step list. Each step (clicks, form-field changes, command keys, scrolls, submissions, navigation) seeks the recording. The step list follows the interaction-trace privacy rules: no input values and no printable keystrokes.
6. Tab videos blur what the site marked private: `[data-threadmark-sensitive]`, the privacy markers of other session tools (FullStory, Hotjar, Clarity, Sentry, LogRocket, and others), and card fields. **Blur** lets the reviewer pick more parts of the page, from the setup card or during the recording (which pauses while they choose); clicking a blurred part again shows it. Everything else visible in the tab is recorded.
7. **Draw** lets the reviewer circle or underline things: strokes appear in coral and fade after three seconds, and the page doesn't receive the pointer while drawing. They're kept as `feedback.video.drawings` (where each began, then `[ms, x, y]` points), so voice recordings replay them over the page too.

Blur boxes and strokes are drawn in Threadmark's own layer above the page, so the tab capture records them and the page itself never changes.

The media never leaves the browser until the reviewer posts. It is handed to `onFeedbackCreate(feedback, context)` as a Blob in `context.evidence`, next to `feedback.evidence[]` metadata with `kind: "recording"`, the container type (`video/webm`, `video/mp4`, `audio/webm`, …), byte size, duration, and dimensions. `feedback.video` carries the mode, the pointer track (`pointer.samples` as `[offsetMs, x, y]`, `pointer.scrolls` as `[offsetMs, scrollX, scrollY]`), and the step `events[]`. Uploading, transcoding, transcription, and summaries belong to your storage or review service. **Copy as Markdown** includes each video's timed steps with their stable IDs, so an agent can follow a walkthrough without watching it.

Recordings use about 1.2 Mbps for tab video, so a 5-minute take stays under common 50 MB upload limits.

If you upload the files while saving, report it so the composer shows how far along it is. For a new comment, `onFeedbackCreate` gets a third argument with `onUploadProgress({ evidenceId, sentBytes, totalBytes })`. Call it as often as your upload allows, and **Post** shows "Uploading 42%" with a progress bar until every file is sent. The Supabase adapter's `store.upsert(feedback, context, saving)` does this for you.

```jsx
onFeedbackCreate={(feedback, context, saving) => store.upsert(feedback, context, saving)}
```

Once your service has stored a file, hydrate it as `{ id, url }` in `context.evidence` instead of a Blob. The URL must be `https:` (or `http:` on localhost), for example a signed storage URL. Threadmark plays or shows the URL and passes the same `{ id, url }` back to `onFeedbackCreate` when someone replies or edits, so stored files are never uploaded twice. `integrations/supabase` is a complete adapter built this way.

Turn the recorder off with `videoRecording={false}`, or change the limit with `videoRecording={{ maxDurationMs: 120_000 }}` (5 seconds to 10 minutes).

## Session replay

With `sessionReplay` on, Threadmark keeps a rolling recording of the last 30 seconds of the page in memory, so a comment can show what happened *before* the reviewer opened Threadmark:

```jsx
<Threadmark projectKey="pk_checkout" sessionReplay />
```

- Recording uses [rrweb](https://github.com/rrweb-io/rrweb) DOM snapshots, not video. It is loaded on demand and starts when Threadmark mounts. The buffer is trimmed continuously; nothing leaves the browser unless a comment is posted.
- While review mode is open, the buffer keeps everything since it opened (up to 11 minutes), so a video recorded in review mode carries its console and network activity too. When a new comment opens, the buffer is attached as **Playback attached**, with counts of console errors and failed requests. The reviewer can preview it, remove it, or attach it again before posting. Saved threads show **View playback**, which opens a player with **Console**, **Network**, and **Actions** tabs.
- Every input, select, and textarea value is masked. `[data-threadmark-sensitive]` and `[data-threadmark-ignore]` regions are blocked from the recording, and sensitive text is masked. Threadmark's own UI is never recorded.
- Console messages of every level and `fetch`/XHR requests are captured with their timing; the summary lists errors, warnings, and failed requests. Request URLs keep the origin, path, and query parameter names, but every query value is replaced with `…`.
- Each request keeps the browser's timing phases (queued, DNS, connect, TLS, waiting, download), its transfer size, and protocol. GraphQL requests keep their operation (`mutation ApplyPromo`), and a response that carries `errors` with HTTP 200 counts as a failed request (`graphql_error`) with its `extensions.code` values.
- The page's own resources (scripts, stylesheets, images, fonts, media, frames) are listed from the browser's resource timing, with their status where the browser exposes it.
- WebSocket connections keep when they opened and closed (with the close code) and each message's direction and size. Message text is kept only with `network.bodies`, filtered like a body.
- Request and response bodies and headers are not kept unless you opt in (see below).
- Console text is scrubbed before it is kept: URLs in messages and stacks keep only their origin, path, and query names; bearer credentials, JWTs, key-looking strings (`sk-…`, `sb_…`, `xox…`, `ghp_…`, `tmk_…` and similar), `password=`/`token:`-style values, email addresses, and long hex or base64 runs are replaced with `[redacted]` or `[email]`.

Replay URL metadata and URL-bearing snapshot/mutation attributes remove query values, fragments, and URL credentials before buffering. Console messages and error stacks redact recognized credential fields and authorization tokens. This is best-effort scrubbing, not detection of arbitrary unlabelled personal data; mark sensitive page regions and inspect the playback before posting. If the event budget is exceeded, replay starts a fresh snapshot and drops older history. Recorder startup failure restores the instrumented browser APIs.

The recording is handed to `onFeedbackCreate` as a gzipped JSON Blob in `context.evidence`, with `feedback.evidence[]` metadata of `kind: "replay"`. `feedback.replay` carries a summary (duration, viewport, console errors, failed requests, and action counts) that agents and issue trackers can use without opening the recording. **Copy as Markdown** includes that summary.

To debug requests in detail, keep their bodies:

```jsx
<Threadmark
  projectKey="pk_checkout"
  sessionReplay={{
    network: {
      bodies: true,
      // Optional, runs last: return the entry (edited) or null to drop this request's bodies.
      sanitize: (entry) => (entry.url.includes("/api/billing") ? null : entry),
    },
  }}
/>
```

Bodies are filtered in the reviewer's browser before they are kept: only JSON, form, and text bodies; fields named
like credentials (`password`, `token`, `apiKey`, `cvc`, `cardNumber`, …) are replaced at any depth; emails, card
numbers, JWTs, and key-shaped strings are scrubbed; nothing is kept from sign-in, token, password, or session
endpoints; only `content-type`, `accept`, and a few response headers (`cache-control`, `etag`, `x-request-id`,
`traceparent`, `server-timing`, …) are kept, never cookies or authorization; and each body is at most 16,000
characters, within a rolling memory budget. If `sanitize` throws or returns anything else, the bodies are dropped.

Change the history length with `sessionReplay={{ bufferMs: 60_000 }}` (5 seconds to 2 minutes). `provider` replaces the built-in recorder; the Threadmark browser extension uses it to record in the page's own JavaScript context.

Under a strict Content Security Policy, the overlay loads its styles through a constructed stylesheet and its fonts as binary data, so it needs no `'unsafe-inline'`. rrweb 2.1.6 itself sets a style attribute on a detached element whenever it records a style change, which a `style-src` without `'unsafe-inline'` or `'unsafe-hashes'` reports as a violation. The browser extension patches that call at build time. If you enable `sessionReplay` on a page with such a policy, expect those reports, or apply the same one-line change (`old.setAttribute("style", m.oldValue)` → `old.style.cssText = m.oldValue`) in your bundler.

## Browser details and app context

Every new comment records the reviewer's browser and device as `feedback.device`: browser and version, operating
system and version (with CPU architecture), desktop/mobile/tablet, touch, screen and viewport size, pixel ratio,
language, time zone, light or dark mode, reduced motion, forced colors, and the browser's own network estimate. In
Chromium browsers the exact versions come from client hints, because the user-agent string freezes them (macOS
always reads 10.15.7, and Windows 11 reads as 10). Nothing is fetched or measured; `deviceDetails={false}` leaves it
out, along with the shorter `feedback.captureEnvironment`.

Add your app's own context with `metadata`. A function is called when the comment is posted, so the values are
current:

```jsx
<Threadmark
  projectKey="pk_checkout"
  metadata={() => ({
    appVersion: import.meta.env.VITE_APP_VERSION,
    workspace: store.workspace.slug,
    flags: featureFlags.enabled(),
    cart: store.cart.items.slice(0, 5).map(({ sku, qty }) => ({ sku, qty })),
  })}
/>
```

- The result must be a plain object that JSON can hold, at most 10 KB once cleaned. Strings are kept to 2,000
  characters and nesting to six levels.
- Keys that name credentials (`password`, `apiKey`, `accessToken`, `csrf_token`, `Authorization`, `cookie`, …) and
  credential-shaped strings (JWTs, `Bearer …`, well-known API key formats) are replaced with `[redacted]`. Leave out
  anything else you wouldn't want reviewers and agents to read.
- The function may return a promise and gets 2 seconds. If it throws, times out, or returns something unusable, the
  comment is posted without it and `onError` reports `metadata_failed`.
- It's stored as `feedback.metadata`, never changes after posting, and **Copy annotations** includes it.

Threadmark for Chrome and the script tag read the same context from the page: set
`window.threadmarkMetadata = () => ({ … })` (or a plain object) on your site.

## Polls

Pass `onPollVote` and the new-comment composer gets **Add a poll**. A poll is attached to a comment: two to
eight answers (or several per person with **Pick any**) that reviewers vote on in the thread. Results show
after you vote, and you can change or take back your vote. The feedback carries
`ask: { kind: "poll", options: [{ id, label }], multiple }`, and option ids stay stable. Comments saved before
beta.15 may carry `ask: { kind: "question" }`; they still show a "Question" label, but new comments can't create one.

Votes are host-owned, like everything else Threadmark stores:

```jsx
<Threadmark
  annotations={records /* { feedback, context: { evidence, poll } } */}
  onPollVote={async (feedback, optionIds) => {
    // Store the reviewer's choice (an empty list takes it back) and return the poll's results:
    // { counts: { [optionId]: number }, total, mine: [optionId], voters: [{ reviewer, optionIds }] }
    return saveVote(feedback.id, optionIds);
  }}
/>
```

Supply current results as `context.poll` on each record. Resolving a poll closes it. The Supabase adapter
implements this as `store.vote` (see `integrations/supabase`).

## Surveys

Ask the people on a page one short question: a poll, a 1–3/5/7/10 scale (numbers, stars, faces or a slider), or an open question, with an optional follow-up. Reviewers write them in the overlay (**Tools → Ask a question**: Question, Where, Who and when), and visitors answer them through a separate, production-safe player. Surveys and answers are yours to store, like comments.

```jsx
// Review overlay: let your team publish and end questions, and read the answers.
<Threadmark
  surveys={surveys}
  surveyResults={results}                 // { [surveyId]: { total, counts, average, texts, summary? } }
  onSurveyPublish={(survey) => save(survey)}
  onSurveyEnd={(id) => end(id)}
/>

// Your live site: shows at most one question per page, once per person by default.
import { ThreadmarkSurveys, summarizeSurveyAnswers } from "threadmark-react/surveys";

<ThreadmarkSurveys surveys={liveSurveys} answerCounts={counts} onAnswer={(answer) => storeAnswer(answer)} />
```

The player waits a few seconds before showing the card, never covers the page with more than one question, and keeps an answer that fails to send on the device, retrying it quietly. `summarizeSurveyAnswers(survey, answers)` turns stored answers into the `surveyResults` shape. A survey stops when you end it, at `endsAt`, or after `stopAfterAnswers` answers.

## Next steps

Pass `nextSteps` and the **Feedback** panel gets a **Next steps** tab beside **Comments** and **Inbox**: a
checklist your review service keeps, for example one distilled by AI from the open feedback, as Threadmark's
hosted service does. Reviewers see progress and whether the list is current, open a step to the quotes behind
it (each opens its thread, here or on its own page through the thread link), and tick steps off.

```jsx
<Threadmark
  nextSteps={{
    steps: [{ id, title, notes, tag, completed, sources: [{ feedbackId, quote, route, author }] }],
    status: { state: "ready", generatedAt }, // or "pending", "generating", "failed" (with error), "off"
    canEdit: true,
  }}
  onNextStepDone={(step, done) => saveStep(step.id, done)} // shows at once; a rejection puts it back
  onNextStepsCopy={(steps) => copyPromptFor(steps)} // adds Copy for agent; runs inside the click
/>
```

Tags are `bug`, `polish`, `copy`, `idea`, and `question`. Everything is shown as plain text. Without
`onNextStepDone`, or with `canEdit: false`, the list is read-only. Like the rest of Threadmark, the SDK never
loads or stores steps itself: supply the updated `nextSteps` after a tick. `integrations/supabase` has a
ready-made hook (`useThreadmarkNextSteps`) for Threadmark's hosted service.

## The Bar and pins

In comment mode the Bar shows its grip, then **Tools**, **⋯ More**, **Comments**, **Inbox** (when the host passes `notifications`) and Close. It adds a short hint only while something is happening: several elements selected, a drag in progress, or a comment being repinned.

**Tools** lists the ways to leave feedback. **Comment** is the default; the others start a one-off capture and return to Comment when it is posted or when the reviewer presses <kbd>Escape</kbd>:

- <kbd>C</kbd> **Comment**: click, select text, or drag an area;
- <kbd>S</kbd> **Sketch on a screenshot**: a Capture bar with Box (<kbd>B</kbd>), Pen (<kbd>P</kbd>), Whole view (<kbd>W</kbd>) and three colours;
- <kbd>R</kbd> **Record an interaction**: up to 15 seconds of clicks and steps while the page stays usable;
- <kbd>V</kbd> **Record a video**: your tab, voice and camera (when `videoRecording` is on);
- **Ask a question**: a poll, scale or open question for visitors (with `onSurveyPublish`);
- **Ask AI to review this page** (with `onAiReview`); and
- **Build a tour**.

**⋯ More** holds everything else. A dot on it shows when the page is paused or pins are hidden, and an Orange dot when comments need repair:

- <kbd>P</kbd> pauses or resumes page animations and media;
- <kbd>H</kbd> hides or shows comment pins;
- **Shrink to a dot** and **Hide on this page**;
- **Share** and **Your settings**, when the host supplies them, and **Open the dashboard** with `dashboardUrl`;
- <kbd>?</kbd> **Keyboard shortcuts**;
- <kbd>Shift</kbd> + <kbd>C</kbd> copies the comments as Markdown;
- **Repair lost comments** opens the first comment whose target needs repair; and
- <kbd>X</kbd> arms a clear; press it again within 3.5 seconds to remove the draft and every saved comment.

<kbd>Escape</kbd> closes the innermost menu or sheet, cancels the current comment, or leaves comment mode. Menus work with the arrow keys, <kbd>Home</kbd> and <kbd>End</kbd>.

Letter shortcuts are off while typing in an input or editable field; <kbd>Escape</kbd> still works. Saved comments stay on the page as numbered pins. Click a marker to open its discussion, edit the original comment, reply to any previous message, or start the visible delete flow. Threadmark keeps records in memory by default; consumers can persist callback results and pass them back through `annotations` after reload. Reopened records resolve stable IDs first, validate saved DOM paths, and use conservative fingerprints only when there is one unambiguous match.

## Stable target IDs

Threadmark builds a locator from a stable Threadmark ID and a DOM path. Add stable IDs to high-value review targets so feedback remains understandable after ordinary layout changes:

```jsx
import { threadmarkTarget } from "threadmark-react";

<button {...threadmarkTarget("checkout-submit-button")}>
  Place order
</button>
```

The helper returns the corresponding data attribute:

```html
<button data-threadmark-id="checkout-submit-button">Place order</button>
```

Use durable, non-sensitive product vocabulary. IDs accept 1–120 letters, numbers, dots, underscores, colons, or hyphens. They should be unique on the rendered page and must not contain user IDs, account data, tokens, or copy that changes frequently. Threadmark intentionally does not capture arbitrary native DOM IDs.

## Product tours (experimental)

`threadmark-react/tours` plays product tours in production. It's a separate entry point that never loads the review overlay, captures nothing, and makes no network requests; an app using it ships about 12 KB minified and gzipped. Because it runs in production, install the package as a regular dependency (`npm install threadmark-react@beta`) when you use tours.

A tour is a data file. Steps point at the same stable IDs used for feedback, so a tour keeps working through layout changes:

```json
{
  "$schema": "https://unpkg.com/threadmark-react/tour.schema.json",
  "id": "welcome",
  "title": "Welcome",
  "showTo": { "path": "/projects", "traits": { "signedUpAt": { "within": "7d" } } },
  "start": { "after": "pageLoad", "wait": "2s" },
  "steps": [
    { "id": "new-project", "target": "projects.new", "title": "Start something new" },
    { "id": "invite", "page": "/team", "target": "team.invite", "title": "Bring your people in", "next": "click",
      "phone": { "target": "nav.menu", "title": "Invite lives in the menu" } }
  ]
}
```

```jsx
import { ThreadmarkTours, useThreadmarkTours } from "threadmark-react/tours";
import welcome from "./tours/welcome.tour.json";

<ThreadmarkTours
  tours={[welcome]}
  user={{ id: session.userId, traits: { signedUpAt: session.createdAt } }}
  navigate={(path) => router.push(path)}
/>;

// Anywhere in the app, e.g. a Help menu:
const tours = useThreadmarkTours();
tours.start("welcome");
```

- **Who and when.** `showTo` takes a `path` (exact, or ending in `*`), a `device`, and `traits` matched against the `user` you pass in. `start` is `"pageLoad"`, a wait after load, `{ "on": "event.name" }` (raise it with `tours.emit()`), or `"manual"`. `repeat` and `afterSkip` decide whether it comes back. By default a visit gets at most one new tour, with a day between tours; change this with `rules={{ perVisit, gap }}`.
- **Progress.** With no setup, progress stays in this browser. To keep it across devices, pass `progress` (the records you loaded) and `onProgressChange` (save each record; it's awaited). Progress records the step ids people have seen, so reordering or adding steps resumes them at the first step they haven't seen. Finished or skipped beats an older in-progress copy.
- **Across pages.** Steps continue on the previous step's page unless they set `page`. With `navigate`, Next takes people there; otherwise the tour points them to it. If they wander off, the tour pauses in a small bar. A `page` is always a path on your own site: values such as `//other.site` or ones containing a backslash fail validation, so a tour file can never send your router somewhere else.
- **When the element isn't there.** Each step waits up to `waitFor.timeout` (5s by default) for its target. If it never appears, or more than one element has the ID, the tour doesn't guess: it offers to skip ahead and sends a `targetMissing` event.
- **Phones and accessibility.** Cards sit beside their target when there's room and become a bottom sheet when there isn't. Focus moves to each step's title and returns where it was afterwards; ← and → move between steps and Esc pauses. Reduced motion and forced colors are respected.
- **Your look.** Cards inherit your page's font. Set colours, radius, and font with `theme` or the `--tm-tour-*` CSS custom properties. Theme values are colours, lengths, and font names; anything that could load a resource, such as `url()` or `image-set()`, is ignored. `checkTourTheme(theme)` lists any text pairs below 4.5:1 contrast, with a nearby colour that passes.
- **Events and notes.** `onTourEvent` receives `started`, `resumed`, `stepShown`, `stepCompleted`, `targetMissing`, `paused`, `skipped`, and `finished`; send them to your analytics if you like. Passing `onTourNote` adds "Something unclear here?" to each step and hands you the note.

- **Strict Content Security Policies.** Text is always rendered as text, never as HTML, and the player loads nothing. Its styles use constructable stylesheets, which `style-src` doesn't block. In older browsers without them it falls back to a `<style>` element; pass `styleNonce` if your policy needs a nonce for that.

Validate hand-written tours with `defineTour()`, which throws a `TourValidationError` listing every problem by path. Invalid tours never play; `<ThreadmarkTours>` reports them through `onError`. The JSON Schema gives editors autocomplete for `.tour.json` files.

### Tours in the Next.js App Router

`threadmarkTarget()`, `validateTour()`, and `defineTour()` work in Server Components, so you can tag server-rendered elements directly. `<ThreadmarkTours>` and `useThreadmarkTours()` are client code: mount the player from a Client Component, usually in your root layout, and pass it Next's router:

```tsx
// app/tours.tsx
"use client";

import { usePathname, useRouter } from "next/navigation";
import { ThreadmarkTours } from "threadmark-react/tours";
import welcome from "./welcome.tour.json";

export function Tours({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  return (
    <ThreadmarkTours tours={[welcome]} path={usePathname()} navigate={(to) => router.push(to)}>
      {children}
    </ThreadmarkTours>
  );
}
```

```tsx
// app/projects/page.tsx (a Server Component)
import { threadmarkTarget } from "threadmark-react/tours";

export default function Projects() {
  return <button {...threadmarkTarget("projects.new")}>New project</button>;
}
```

### Build tours in Tour mode

Pass your tour files to the review overlay as well, and the Bar's Tools menu gains **Build a tour**. With Vite, add the dev-server plugin so **Save to code** writes files straight into your project:

```js
// vite.config.js
import react from "@vitejs/plugin-react";
import { threadmarkTours } from "threadmark-react/vite";

export default defineConfig({ plugins: [react(), threadmarkTours()] });
```

```jsx
import { Threadmark, saveTourToDevServer } from "threadmark-react";

<Threadmark tours={[welcome]} onTourSave={saveTourToDevServer} />;
```

The plugin only runs on the dev server (`apply: "serve"`), so production builds never include it. Saving updates the existing file with the same tour id wherever it lives, or creates `tours/<id>.tour.json` (change the folder with `threadmarkTours({ dir: "src/tours" })`). It accepts only same-origin requests carrying its own header, only valid tours whose id matches the file name, and only `<id>.tour.json` files inside the project, written atomically. Vite then reloads the app's tour import as usual. With another dev server, write your own `onTourSave`, or reuse `saveTourRequest` from `threadmark-react/vite` in its middleware.

In Tour mode, clicking an element on the page adds a step that points at it; the host's own click handlers don't run. Elements without a stable id aren't added; the panel suggests an id and a `threadmarkTarget()` snippet to paste into your code first. The panel edits each step's title, text, style, and how it moves on, reorders and deletes steps, and sets who sees the tour and when. Numbered outlines show where the steps are on the current page.

- **Try it** plays the draft with your app's `<ThreadmarkTours>` (or a temporary player if there isn't one). Nothing is saved or reported while it plays.
- **Copy file** copies the tour as `.tour.json` contents.
- **Save to code** appears when you pass `onTourSave`. Browsers can't write to your repository, so the callback does the writing: `saveTourToDevServer` with the Vite plugin, or your own. It's awaited; if it resolves with `{ path }` the panel names the file it wrote, and if it rejects, the draft stays and the panel shows why it didn't save.

To talk a step over, open it and choose **Comment on this step**. That opens the ordinary composer on the step's element, and the saved feedback carries `tourStep: { tourId, stepId }`, so it's stored, replied to, and resolved like any other comment through `onFeedbackCreate`. Each step shows how many open comments it has, and opening one shows its thread; Tour mode comes back when it closes.

Drafts live in the overlay until you save or copy them. Tour mode is part of the review overlay, so it follows the same environment rules and never runs in production.

### Check tours in CI

```sh
npx threadmark tours check
```

The check finds every `*.tour.json` (or `*.tour.js` / `*.tour.ts` that exports a tour) under the current folder, validates it, and looks for each step's target in your code as `threadmarkTarget("id")` or `data-threadmark-id="id"`. It skips `node_modules`, build output, and hidden folders, and exits with 1 when a tour is invalid or a step's target is gone, so a redesign that breaks a tour fails the build instead of the tour:

```text
welcome · 4 steps  tours/welcome.tour.json
  ✓ projects.new       src/ProjectsHeader.tsx:18
  ✓ nav.templates      src/Sidebar.tsx:42
  ✕ team.invite        not found in the code
  ? project.publish.7  built at runtime from "project.publish.…" (src/ProjectCard.tsx:61); can't check statically

1 step has lost its target. Repin moved steps in Threadmark's Tour mode, or update the target ids.
```

Ids built at runtime can't be checked by reading the code. Template ids such as `` threadmarkTarget(`project.publish.${id}`) `` match by their fixed start and are reported, not failed; at runtime a missing target sends a `targetMissing` event instead. Use `--root <dir>` to check another folder and `--json` for machine-readable output. Loading `.tour.ts` files needs a Node version that runs TypeScript directly (22.18 or newer); otherwise use `.tour.json`.

## List your components (experimental)

`threadmark components scan` finds shared React, Vue, Svelte and Angular components and Web Components. Scanning is local and reads source files without importing the application.

```bash
npx threadmark-react@0.1.0-beta.16 components scan
```

It prints a summary and saves `threadmark.components.json` in the scanned folder. Your code is only read, never run, and nothing is uploaded. The file holds names, options, file paths, counts and token values, but no source code.

| In the file | What it tells you |
| --- | --- |
| `libraries` | The folders that act as your design system. shadcn's comes from `components.json`. Others are found by name (`ui`, `design-system`) or by how widely their components are used |
| `components` | Each component's file, how often it's used, and which files use it. `options` lists choices such as `variant` with a count for each, `flags` lists on/off props, and `element` is the HTML tag it renders |
| `plainHtml` | Plain `<button>`, `<input>` and similar outside your library, with the component that renders the same tag. Some will be there for a reason |
| `packages`, `icons` | Components rendered from outside packages, and icon folders, which are counted but not listed |
| `tokens` | CSS variables set for the whole page, their dark values and source files. `darkFile` identifies a separate dark stylesheet. `duplicates` lists other files that declare the same name for the same theme |

- **Counts are from your code, not your traffic.** Stories, tests and playgrounds are counted apart, as `exampleUses`.
- **`varies`** counts uses whose value is decided while the page runs, so the code alone can't say.
- **`guessed: true`** marks options worked out from repeated use, because the component has no types to read.
- Libraries inferred from usage list their `definitionFiles`. Other files in the same folder still count as consumers.
- Where files disagree, the last declaration in scan order wins for each theme. Check the other definitions against the stylesheets your page actually loads.

Options: `--root <dir>` scans another folder, `--out <file>` saves somewhere else, and `--json` prints the result without saving. It exits with 1 when no shared components are found. A file that isn't an earlier scan is never replaced.

The scan follows local imports, common `tsconfig` aliases, workspace packages and re-exports. Dynamic registrations, aliases available only at runtime, inherited external types and Astro files can fall outside the scan.

### Framework support

Use the same `components scan`, `preview`, `check` and `build` commands for individual frameworks or a mixed project. Install Vite in the project. Threadmark uses the project's installed runtime and plugins. Only React projects need React peers for the CLI. For framework-independent feedback, see [Mount feedback in any framework](#mount-feedback-in-any-framework).

| Source | Project packages | Supported inputs |
| --- | --- | --- |
| React JSX or TSX | React 18+ and React DOM | React props, JSX examples and Threadmark stories |
| Vue 3 `.vue` | `vue`, `@vitejs/plugin-vue` | `defineProps`, local TypeScript declarations, defaults, Options API props and default slot text |
| Svelte 5 `.svelte` | `svelte`, `@sveltejs/vite-plugin-svelte` | Destructured `$props()`, legacy `export let` and literal bindings |
| Angular 20.3 standalone components | Matching `@angular/core`, `@angular/common`, `@angular/compiler`, `@angular/platform-browser`, RxJS and tslib | Element selectors, `@Input`, signal inputs, inline or local templates and styles |
| Web Components | Vite and any library the element imports | Literal `customElements.define` registrations or `@customElement`, observed attributes, setters and property declarations |

Open **Docs** for generated reference pages and usage examples. Save named variants and use **Export JSON** with `components check --variants`. Each change remounts the native component in its own frame. The preview does not bootstrap the whole application. Application-specific providers, dynamic component selection, named slots and complex projected content may need additional integration. The Angular preview uses JIT and a zoneless application. All five frameworks support stories, MDX guides and source generation. React preview providers are specific to React.

Try the four native renderers in the repository's `examples/frameworks` workspace. The project includes ordinary consumers, separate stories with play tests, and interactive MDX pages. Automatic checks use the consumers alone.

## Preview your components (experimental)

`threadmark components preview` shows those components live on a local page, with controls to change them. There are no stories to write: each one starts from values your code already uses.

```bash
npx threadmark-react@0.1.0-beta.16 components preview
```

The versioned command works even with an older SDK installed. It prints a link to open. Tabs along the top lead to **Components** and to each sort of design token you have, including **Colors**, **Typography** and **Spacing**.

The dashboard remembers your selection in this browser by an identifier derived from the local project folder. The folder path stays on your machine. If you move your checkout, select it again.

In **Components**, pick a component, change its options and text, see it on its own or inside the parent your code puts it in, try it at phone, tablet and desktop widths, and copy the code for what you made.

- **Canvas** lets you set a preset or custom background, toggle the dot grid and expand the preview. Press Escape to return. Named variants include the background and grid.
- **Docs** shows the current component markup, the source locations and usage examples, plus a prop table with TypeScript types, required or optional status, literal defaults and available JSDoc. JavaScript props inferred from usage are marked **Inferred**. Open an example in the canvas to try it with generated values for dynamic expressions. Restart the CLI to refresh the scan after changing declarations.
- **Accessibility** runs axe-core locally against the rendered component and its surroundings, including portals. Failed rules include affected selectors and suggested fixes. Review incomplete checks separately. Nested frames are excluded. Check generated sample values and parent components before treating a finding as a production defect. Test keyboard use and screen reader behavior manually.
- **Share** creates a portable review library. Add a snapshot for each component or variant, check the images for private content, then choose **Download library**. The resulting HTML works offline. It includes images, names and prior feedback. Form fields and embedded media are hidden, but visible text and images can still contain sensitive information. Source, local paths and JS props are excluded.
- **Map** lists the source files and lines that use the component. Choose a shared child to open its map. These connections come from JSX and template references in the scan. Dynamic calls and components outside the scan may be missing.
- **Changes** in Threadmark Cloud opens a team comparison of the current screenshot and layout against a shared baseline. The project, relative file, component name, variant name and width preset identify the baseline across checkouts. Check the image before you confirm a save. Visible text or images can be sensitive. **Comments** shares notes and thread links with project members and owners. The CLI never receives Cloud credentials or team feedback.
- **Compare with Figma** lets a project member check the visible component root against an approved design in Threadmark Cloud. The preview sends the dashboard a masked capture and selected root styles. Pixel comparison requires one fully visible root and a design image of the same size. The comparison stays in the browser. Only the approved design link and optional reference image are shared when an owner confirms.

In the standalone preview, **Save baseline** compares visible elements in DOM order, their positions, dimensions and selected computed styles. Edit a control or change your code, then **Check again**. Keep the same canvas dimensions. Each component and width preset has one local layout baseline per checkout and preview origin in this browser. If storage is unavailable, it lasts for this visit. The layout check handles up to 300 visible elements and displays the first 100 differences.

In the standalone preview, **Changes → Save screenshot** adds a separate PNG baseline for the component, parent, named variant and width preset. Reopen **Changes** or choose **Compare pixels** to see the changed pixel count, percentage and mask at matching dimensions. The dot grid is omitted. Rendered text, images and browser font metrics affect comparisons. Use the same browser and stable sample data. Dynamic media and complex CSS can differ from the live view.

To collect feedback, open the downloaded HTML in a browser, select a snapshot and enter your name. Comment, approve or request changes, then choose **Download feedback** before closing the tab. Return the JSON file to the owner. In the original preview, **Share → Import feedback** merges responses by snapshot and ignores duplicates. A new snapshot starts a separate review. Downloads are manual and reviewer names are self-reported. Use these decisions for design feedback only.

Local screenshot baselines and the review library are stored in IndexedDB for this browser origin and checkout. If storage is blocked they last only for the visit. Keep the same preview port for imports. Removing a snapshot removes its feedback. No review files are automatically sent anywhere.

**Controls** reads TypeScript props and infers common JavaScript inputs from destructuring, member access, array callbacks and literal examples. It supplies sample rows and nested values for missing data. The color picker also accepts CSS text. Icon controls support both React nodes and component props. Edit arrays and objects as JSON. Invalid edits leave the last valid preview in place. Callback controls can log calls, sync common `onChange` values, return a boolean or leave a handler unset.

**Variants** saves the current props, parent, width and background. Enter a name and choose **Save**, then use **Saved variants** to restore it. **Reset** discards edits to the selected variant. Select **Default** to return to the original preview. Edit a saved variant and choose **Update**, or enter a different name to keep both. Delete requires a second click. Variants live in this browser for this origin (including port), checkout, file and component. In a storage-blocked frame they last for the current page only. Use sample data, and keep secrets out of the controls.

In Cloud, **Team variants** lets you review and explicitly share changed scalar
controls and canvas settings. A project member can apply a named state to a
compatible component in another checkout. The Cloud **Map**, **Tokens** and
**Health** views read local dependency metadata, CSS tokens and accessibility
summaries. Browser-only variants remain local unless you choose to share a state.

### Threadmark stories and optional Storybook compatibility

Threadmark stories are the default for React, Vue, Svelte, Angular and Web Components. Add a file such as `Button.threadmark.js` beside a component. You can also use `.threadmark.jsx`, `.threadmark.ts` or `.threadmark.tsx`. Export the component metadata and a named object for each state. Threadmark runs these stories locally, even when Storybook is installed. No Storybook packages or configuration are required.

```js
import Button from "./Button.vue";

export default { component: Button };
export const Ready = {
  args: { label: "Save" },
  async play({ canvasElement, step }) {
    await step("Save", () => canvasElement.querySelector("button").click());
  },
};
```

| Framework | Story component | Custom rendering in the local runner |
| --- | --- | --- |
| React | An imported function or class | JSX or a React element |
| Vue | Default import from `.vue` | Vue component options with setup and template, or a VNode |
| Svelte | Default import from `.svelte` | `{ Component, props }` |
| Angular | Exported standalone class | `{ props }` or a template bound to props, with optional module imports |
| Web Components | Import the registration module and use the literal tag, such as `component: "publish-action"` | A DOM node or a Lit template when the app supplies Lit |

The default mount uses the component and args. The native adapters also accept DOM output. Use `canvasElement` for DOM checks and `shadowRoot` for open shadow trees. Framework-specific addons, dependency injection configurations and custom render contracts outside the table can require additional integration.

**Automatic preview** stays selected when you open a component. Pick a named story under **Controls → Stories** to run it. Its link, saved variants and screenshots are specific to that story. **Interactions** runs its optional `play` function and shows each named step. **Debug** pauses before the first step. Use **Next step**, **Continue** or **Run again** to inspect a failure. CI waits for completion and fails on setup or assertion errors.

#### Existing Storybook projects

To keep importing existing Component Story Format (CSF) files, add `--storybook` to each command where you want them. The option adds CSF alongside Threadmark stories. The picker lists Threadmark stories first and marks imported stories with “Storybook”. Source files stay in place.

```bash
npx threadmark components scan --storybook
npx threadmark components preview --storybook
npx threadmark components check --stories --storybook
npx threadmark components build --storybook --out dist/library --version v1
```

Use `--stories --storybook` with existing Storybook visual baselines. Plain `--stories` checks only Threadmark stories and uses the report mode `stories`. Keep a separate baseline for that inventory. Automatic checks exclude both formats.

Keep your `*.stories.tsx`, `*.stories.jsx`, `*.stories.ts` or `*.stories.js` files beside your code. The scanner follows the default export's `component` to a local component or a registered custom element.

The importer supports [Component Story Format](https://storybook.js.org/docs/writing-stories/csf) object stories, functions and bound templates. It combines component and story args, render functions, decorators and simple argTypes options and mappings. Literal `includeStories` and `excludeStories` arrays and regular expressions filter the list. The scan records file names, lines and exports in `components[].stories` and reports unsupported modules under `checked.storyIssues`. Stories alone add no application uses.

On Node 22.5+, the scanner can read literal `stories` patterns in `.storybook/main.*` to exclude custom story paths from app usage. It never runs that file. Only `--storybook` indexes matching CSF files or reports configuration errors. It also recognizes `preview.meta()` and `meta.story()` with a local component. For standard CSF the selected story loads `.storybook/preview.*`. React stories use the project's [React portable stories](https://storybook.js.org/docs/api/portable-stories/portable-stories-vitest) runtime when available. Keep compatible versions of `storybook` and `@storybook/react` installed in the app for globals, testing helpers, custom mounts and factory stories. The compatibility tests use 11.1.2. Plain CSF, decorators, loaders and native DOM plays can also run without those packages.

React projects with portable stories can use `canvas`, `userEvent` and `expect` from the Storybook testing API to find controls, type, click and assert results.

For network mocks, use MSW 2 handlers in `parameters.msw.handlers` (arrays or named groups). The app must resolve `msw` and `@mswjs/interceptors`. The preview adapts `msw-storybook-addon` inside the story frame and intercepts fetch and XHR without registering a service worker. With mocks active, unmatched external requests, writes and `/api` requests receive 503.

Only preview projects you trust. Vite loads project code and the selected story executes in the browser. Dynamic Storybook configuration and arbitrary addon or builder plugins still need Storybook. Automatic checks run separately and never import the stories or their preview configuration.

### Publish an interactive library

Build a standalone static site from your trusted project. The site includes the live canvas, controls, stories, authored guides, tokens and local checks. Visitors need a browser. The build uses Vite and the frameworks installed in the project.

```bash
npx threadmark components build --out dist/library --version v1
npx threadmark components build --out dist/library --version v2
```

Serve the entire output directory over HTTP or HTTPS on a static host. Keep previous versions in the same directory between deployments. The root opens the latest release and the version picker links to earlier builds. Each version has permanent component links such as `v1/#TourAction`. Reusing a version label fails. Use a dedicated output directory. The build refuses unrelated nonempty directories.

Use `--no-setup` for an automatic-only site. Default builds include project preview setup, Threadmark stories and MDX. Add `--storybook` to include CSF. Publication is separate from building. Review the output before sharing because the compiled client code, sample content, file names, usage snippets, tokens and any embedded client-side environment values are visible to visitors. Host private projects behind your own access controls. Browser-saved variants and feedback stay local. Static sites have no source writer.

### Author guides with MDX

Install `@mdx-js/mdx` v3 as a development dependency in your app. Add `Button.mdx` beside the component or name the page after its source file. Place shared principles and guidelines under `docs/design-system/` or use the suffix `.threadmark.mdx`. Open **Docs** to switch between guides and the generated reference. Native MDX can import real components and compose interactive examples.

```mdx
import { Button } from "./Button.jsx"

# Primary actions

Use a clear verb. Keep one primary action per section.

<Button onClick={event => { event.currentTarget.textContent = "Saved" }}>Save changes</Button>
```

For Vue and Svelte use a default component import. For Angular import the named class. Write the component as an MDX element, for example `<ApprovalAction label="Approve" count={2} />`. For a custom element, import its registration module and write its tag. Use direct imports of scanned components for live examples. Native-only projects use Threadmark's DOM renderer for Markdown, HTML and these component mounts. React projects retain React MDX semantics.

Only include trusted MDX. Each guide runs in a dedicated document. Storybook-specific addon blocks still require their own runtime. Automatic checks skip guide code.

### Save variants as stories

Start a local preview with `npx threadmark components preview --write-stories`. Save a named variant, choose **Save as story**, review the destination and code, then choose **Create story**. The default is `.threadmark.jsx` for React and `.threadmark.js` for the other frameworks. Restart the preview to see your story. For an optional `.stories.jsx` or `.stories.js` export, choose **Use Storybook CSF** during review and restart with `--storybook`. Enabling imports leaves the default save format unchanged. The writer creates a new sibling file with exclusive creation. Existing files stay untouched. It accepts component and variant data on the local origin only. The normal preview stays read-only.

The generated story captures the saved component args, including simple callback stubs. Check the output for private values. Runtime services, decorators, custom renders and parent layouts are not reproduced. Complex runtime inputs can require hand-authored stories. **Export JSON** saves all the selected component's named variants for visual checks, including parent and canvas settings.

### Check components in CI

Install `threadmark-react` and Playwright in the app. After a clean install, run these commands in CI. The second check runs authored stories. It is optional and works without Storybook.

```bash
npx playwright install --with-deps chromium
npx threadmark components check --a11y --out reports/automatic.json
npx threadmark components check --stories --a11y --out reports/stories.json
```

Each command starts a local preview, opens each case in a fresh browser context and shuts down. The default Chromium run checks in-use components across all libraries with project setup, stories and fixtures excluded. The separate `--stories` run checks named Threadmark exports, including stories for components without application uses. Neither run uses `threadmark.preview.*`. Use `--root <dir>` or `--library <folder>` to narrow the scope. Output paths are relative to the working directory.

Check multiple browsers, color schemes and viewport sizes together. Add `--variants <file>` to replay exported variants as a separate inventory. Add `--stories` for variants saved on a Threadmark story, or `--stories --storybook` to include CSF.

```bash
npx playwright install --with-deps chromium firefox webkit
npx threadmark components check --browser chromium,firefox,webkit --theme light,dark --viewport 390x844,1280x800 --variants TourAction.variants.json --baseline ci/variants.json --update-baseline
npx threadmark components check --browser chromium,firefox,webkit --theme light,dark --viewport 390x844,1280x800 --variants TourAction.variants.json --baseline ci/variants.json --out reports/variants.json
```

The first run creates a baseline after all cases pass. Review it and keep it under source control. Each matrix entry uses a native browser screenshot and is identified by component, optional story and variant, browser, theme and size. Explicit viewports override saved widths. Themes set the browser color scheme, the document's `data-theme` and its `dark` class. A fixed background saved with a variant is preserved. Reports record pixel hashes and failures without raw prop values. Keep the default baseline separate from each matrix. Pin browser versions, OS and fonts for repeatable results.

An empty run, unreadable input for that mode, a failed render, invisible content or a failed check exits with 1. Invalid options exit with 2. `--a11y` fails on axe violations and lists incomplete checks for human review. `--json` prints the same versioned report as `--out`, with separate rendered and passed counts. Keep artifacts private if file names or labels are sensitive.

For visual regression checks, review the initial output and create a baseline in a stable environment. Commit the baseline and run the comparison on pull requests.

```bash
npx threadmark components check --baseline ci/automatic.json --update-baseline
npx threadmark components check --baseline ci/automatic.json --out reports/automatic.json
```

The baseline records dimensions and exact pixel digests. Added, missing or changed previews fail comparison. Only an explicit update after all checks pass can replace it. Use separate files for automatic and story runs. Pin Chromium, fonts and the OS for comparisons. Live clocks, images and other changing content can affect pixels.

### Optional preview providers and fixtures

Automatic previews follow props into child components and helpers. They can infer nested lists, callback results, image blobs and simple context values. If a component measures siblings through a ref, the preview can reuse the surrounding JSX. Generated samples are for inspecting the UI. They cannot reproduce every service response or recording format.

Run `threadmark components preview --no-setup` to check the automatic result even when a preview file exists. This skips project providers, prop overrides and Storybook imports.

The analyzer follows common `Promise.all` results through React state and preserves declared defaults for dynamic values. For an unresolved prop passed to `new Replayer(...)` from `rrweb`, the preview uses the project's own recorder in a temporary, non-interactive frame. It records a generated progress indicator there. The recorder never runs against the dashboard or the editor. The resulting events stay in memory and are excluded from saved variants and copied JSX.

If a component needs context or domain data, put `threadmark.preview.tsx` or `threadmark.preview.jsx` at the app root. Restart the preview after adding it. Both exports are optional. This file runs in the preview frame only and is excluded from the component scan.

```tsx
import type { ReactNode } from "react";
import { TeamContext } from "./src/team";

export function PreviewProvider({ children }: { children: ReactNode }) {
  return <TeamContext.Provider value={{ name: "Studio" }}>{children}</TeamContext.Provider>;
}

export function getPreviewProps({ name, file }: { name: string; file: string }) {
  if (name === "Roster" && file === "src/ui/Roster.tsx") {
    return { people: [{ id: 1, name: "Alex" }], store: { refresh: async () => [] } };
  }
  return {};
}
```

The provider also receives `name` and `file`. Return props synchronously. Plain JSON overrides inferred values and can be edited. Runtime props such as functions, services, refs and React elements stay inside the frame and are omitted from copied JSX and saved variants. Use local fixtures and stub services. The preview still blocks outbound API calls.

### Tokens and navigation

Use **Grid** for color swatches or **Table** to compare light and dark values side by side. The theme selector chooses the value to inspect or copy. In **Typography**, enter your own sample to compare type styles. Return to **Components** to reopen the component you were viewing.

The other tabs show the CSS variables your project sets for the whole page. Colors that run from 50 to 950 sit together as one row. **Typography** starts with your typefaces, then shows the size, weight and line height of each text style as one sample in your own font, and tokens with a dark value can be seen both ways. Choose a token to see what it links to, which file sets it, and to copy it. Tokens kept in a Tailwind config file, SCSS variables or JavaScript aren't read yet.

**Find your way around.** Use **Group by** to sort the list:

| Group by | What you get |
| --- | --- |
| Automatic | The best fit for how your code is arranged: folders first, then files, then names |
| Folder, File or Name | How your code is arranged. A folder holding a single component isn't made a group |
| Type | Buttons, inputs, navigation, pop-ups and so on, guessed from each component's name and HTML element |
| Page | Which parts of your app use each component. One component can be under several |
| Most used | How many files each one is used in |

A way that wouldn't separate your components isn't listed. Parts such as `Table.Row` always sit under `Table`. If your project has more than one component folder, switch between them at the top of the list. **Shared across the app** holds components that several files use but that aren't in a component folder.

| Your project | What you need |
| --- | --- |
| Vite and React | Nothing more. The preview uses your own Vite config and styles |
| Next.js | Vite, only for the preview: `npm install --save-dev vite @vitejs/plugin-react`. Links, images and routing get simple stand-ins, server code is left out, and `.env` files aren't read |

- **It runs your code, on your computer only.** Requests to `/api`, anything that would save, and requests to other sites are refused. Images, fonts and scripts still load.
- **Connect to Threadmark Cloud.** Open a project's **Components** tab and choose **Show my components** while the command is running. The dashboard checks ports 5199 to 5203. The live preview runs locally. Cloud uses the relative source path and component name to load team feedback. Posting a comment, attaching a thread or confirming a screenshot baseline shares it with project owners and members. In Safari, use the standalone link printed in the terminal.
- **Nothing is written in your project.** Vite's cache goes in your computer's temporary folder.
- **Check inferred samples.** Text such as "Label" stands in for dynamic content. Supply a fixture for application-specific data, providers or layout. Sizes set through CSS modules where a component is used aren't picked up.
- **Edits to a component show right away.** Stop and start the command to pick up new components or new options.

Options: `--root <dir>` previews another folder, `--library <folder>` picks which component folder to show first, `--port <number>` sets the port (5199, or the next one free), and `--open` opens your browser. React 18 or newer is needed.

## Universal comments

Threadmark asks one question for every annotation: **What should change?** The answer is submitted as the top-level `comment` value, whether the reviewer clicked an element, highlighted text, selected a group, dragged a region, marked up a selected screenshot area, or recorded an interaction trace. This keeps the capture step lightweight while still allowing a reviewer to describe the requested change directly.

Reopening an annotation displays the original comment and its replies as one compact, author-attributed thread. The composer below the thread adds a reply; **Reply** on a specific message targets that message. **Edit** on the original comment turns it into an inline editor with its own **Cancel** and **Save**, and saving keeps the discussion open. A reply records its own stable ID, parent message ID, comment, author, and timestamps. Reply changes are delivered through the same `onFeedbackCreate` upsert boundary, so existing storage adapters only need to persist the returned feedback record.

Deleting a reply removes only that reply. Deleting an annotation removes its original comment, every reply, and approved evidence. Both actions replace the normal popover action toolbar with an impact summary, **Cancel**, and a final destructive button; there is no hidden right-click deletion path.

Each selected element includes its tag, role, accessible name, normalized visible text, viewport bounds, route, capture time, and locator candidates. A native text highlight produces `captureKind: "text"` and records the exact normalized quote as `target.selectedText`. Grouped feedback includes an ordered `targets[]` collection and `target` identifies its primary member. Region feedback adds viewport, page, and normalized geometry. Pencil feedback produces `captureKind: "screenshot"`, describes the reviewer-selected crop, and references only approved raster evidence. Interaction feedback produces `captureKind: "interaction"`, ordered target references, and a versioned `interaction.events[]` trace.

## Reviewer identity

Threadmark does not authenticate users. Pass the authenticated user from your application through `reviewer`:

```jsx
<Threadmark
  projectKey="pk_public_project_identifier"
  reviewer={{
    id: session.user.id,
    displayName: session.user.name,
    avatarUrl: session.user.image,
  }}
/>
```

New feedback stores the reviewer as the immutable `author`; saved discussion messages display an avatar, full name, timestamp, and **You** indicator for the active reviewer. Edits preserve the original author and store the active reviewer in `lastEditedBy` with a new `updatedAt`. Replies store their own author and timestamps. The payload only accepts `id`, `displayName`, and an optional public or same-origin `avatarUrl`. Keep authorization server-side, resolve the stable ID against your own user directory, and never put access tokens, signed asset URLs, or sensitive profile data in this object.

## Receive feedback

`onFeedbackCreate` receives a local, normalized payload plus an evidence sidecar after the reviewer submits the anchored popover. Threadmark awaits a returned promise, shows success only after it resolves, and keeps the popover open if it fails:

```jsx
<Threadmark
  projectKey="pk_public_project_identifier"
  environment="preview"
  enabled
  allowedHosts={["preview.example.com"]}
  onFeedbackCreate={async (feedback, { evidence }) => {
    await saveFeedback(feedback, evidence);
  }}
/>
```

### Persist and restore annotations

Threadmark deliberately does not choose a database. Store the callback record in your application or hosted review service, then hydrate the authoritative records back into the overlay. Approved screenshot `Blob`s remain in `context.evidence`, so use Blob-capable storage rather than serializing them into JSON:

```jsx
const [annotations, setAnnotations] = useState([]);

<Threadmark
  projectKey="pk_public_project_identifier"
  annotations={annotations}
  onFeedbackCreate={async (feedback, context) => {
    await reviewStore.upsert(feedback, context);
    setAnnotations(await reviewStore.list());
  }}
  onFeedbackDelete={async (feedback) => {
    await reviewStore.remove(feedback.id);
    setAnnotations(await reviewStore.list());
  }}
  onFeedbackClear={async (feedback) => {
    const ids = feedback.map((item) => item.id);
    await reviewStore.clear(ids);
    setAnnotations((current) => current.filter((item) => !ids.includes(item.feedback.id)));
  }}
/>
```

Each `annotations` entry has the shape `{ feedback, context }`. Hydration normalizes payloads and replies, verifies evidence metadata against each Blob, restores exact text ranges when the quote still has one match, and repairs every member of a multi-target annotation independently. Region and screenshot records retain their saved page geometry. Records are scoped to the active `projectKey` and canonical route. Create, edit, reply, reply-delete, annotation-delete, and clear mutations may return promises; a rejected mutation leaves the existing discussion visible.

Comments stay visible when a page is updated or opened on another deployment. If the exact target no longer matches but one likely element does (same tag and role with similar text, or the same DOM position), its marker appears there in a dashed **element changed** style; nothing is attached until a reviewer chooses **Confirm location**, which is saved as a repin with the previous location in `pinHistory`, or **Choose another**. If nothing matches, a faded ghost marker and outline show the element's last known page position (`target.pageBounds`, recorded for new comments) with its original build, and the thread offers **Repin comment**. Region and Pencil comments from another build use the same ghost treatment. If a target matches more than one live element, Threadmark refuses to guess. **⋯ More → Repair lost comments** opens the affected comment, the popover shows **Target needs repair**, and the original comment and approved evidence remain available. Partial groups report how many members restored without silently shrinking `targets[]`. **Recheck** reruns resolution after the host page changes.

Editing a saved annotation also offers **Copy link**. Deep links use the `threadmark` URL query parameter, for example `?threadmark=feedback-id`; after the consumer hydrates that route's records, Threadmark enters Review mode and opens the exact annotation automatically. Treat annotation IDs as non-secret identifiers and keep authorization in the hosted review service.

Example payload:

```json
{
  "id": "8f63f494-5a49-4d91-ae53-430294ef4113",
  "projectKey": "pk_public_project_identifier",
  "environment": "preview",
  "buildId": "marketing-site-2026-08-12",
  "route": "/pricing",
  "captureKind": "element",
  "target": {
    "tagName": "h1",
    "role": "heading",
    "accessibleName": "Move work forward, faster.",
    "visibleText": "Move work forward, faster.",
    "bounds": { "x": 64, "y": 210, "width": 520, "height": 130 },
    "locatorCandidates": {
      "stableId": "marketing-hero-title",
      "id": null,
      "domPath": "[data-threadmark-id=\"marketing-hero-title\"]"
    },
    "route": "/pricing",
    "capturedAt": "2026-08-12T10:24:00.000Z"
  },
  "targets": [{ "tagName": "h1", "role": "heading", "route": "/pricing" }],
  "evidence": [],
  "comment": "Make the headline explain how the product turns feedback into shipped improvements.",
  "createdAt": "2026-08-12T10:25:00.000Z",
  "updatedAt": "2026-08-12T10:25:00.000Z",
  "author": {
    "id": "user_42",
    "displayName": "Emily R.",
    "avatarUrl": null
  },
  "lastEditedBy": {
    "id": "user_42",
    "displayName": "Emily R.",
    "avatarUrl": null
  }
}
```

The repeated target entry above is abbreviated for readability; runtime `targets[0]` is the same normalized descriptor as `target`.

Native text feedback uses the same contract with its text-specific capture metadata:

```json
{
  "captureKind": "text",
  "target": {
    "kind": "text",
    "selectedText": "Move work forward, faster."
  },
  "comment": "Replace this phrase with a clearer product outcome."
}
```

Screenshot markup also uses the universal comment contract. The JSON contains serializable evidence metadata, while the actual marked-up image remains in the callback sidecar:

```json
{
  "captureKind": "screenshot",
  "evidence": [
    {
      "id": "evidence_viewport_1",
      "kind": "snapshot",
      "source": "dom-renderer",
      "quality": "captured",
      "mimeType": "image/webp",
      "byteSize": 48216,
      "pixelSize": { "width": 1440, "height": 900 },
      "redactionCount": 3,
      "warnings": []
    }
  ],
  "comment": "Keep this card aligned with the marked guide."
}
```

Snapshot Blob data is never placed in JSON. For a submitted region or screenshot annotation, `feedback.evidence` contains whitelisted metadata while `onFeedbackCreate(feedback, context)` receives the matching `{ id, blob }` in `context.evidence`. The editor's marks are baked into that approved Blob. For a sketch, **Comment ↵** on the Capture bar is the attachment approval; cancelling the editor exposes no screenshot Blob to the callback. Existing one-argument callbacks continue to work. Consumer callbacks are isolated: an exception thrown by a callback does not crash the overlay.

Interaction traces are JSON-only and use the same `onFeedbackCreate` persistence boundary:

```json
{
  "captureKind": "interaction",
  "interaction": {
    "version": 1,
    "startedAt": "2026-08-28T08:00:00.000Z",
    "durationMs": 3200,
    "events": [
      { "type": "click", "offsetMs": 120, "targetIndex": 0, "button": 0, "x": 428, "y": 212 },
      { "type": "input", "offsetMs": 640, "targetIndex": 1, "inputType": "search" },
      { "type": "keydown", "offsetMs": 1180, "targetIndex": 1, "key": "Enter", "modifiers": [] },
      { "type": "navigation", "offsetMs": 3200, "route": "/results" }
    ]
  },
  "comment": "Keep focus in search while results update."
}
```

The recorder is intentionally not a screen or video recorder. It never requests display-capture permission, stores input values, or stores printable keystrokes. Consumers should still treat target names and routes as review-session data and enforce authorization in their persistence layer.

## Sensitive and ignored elements

Threadmark does not allow these controls to become selection targets:

- `input`, `textarea`, `select`, and `option`;
- `[contenteditable="true"]`; and
- any element inside `[data-threadmark-sensitive]`.

Mark an entire sensitive region when its visible copy or descendants should not be captured:

```jsx
<section data-threadmark-sensitive>
  <AccountDetails />
</section>
```

Privacy markers you already use for other session tools work too: FullStory (`.fs-mask`, `.fs-exclude`, `.fs-block`),
Hotjar (`[data-hj-suppress]`, `[data-hj-masked]`), LogRocket (`[data-private]`), Microsoft Clarity
(`[data-clarity-mask]`), Sentry (`.sentry-mask`, `.sentry-block`, and their `data-` forms), rrweb (`.rr-block`,
`.rr-mask`), OpenReplay, Highlight, ContentSquare, Matomo, Heap, Amplitude, and Jam (`[data-jam-blur]`). Screenshots
mask those regions, session replays block or mask them, and tab videos blur them.

Exclude product UI that should never receive feedback with `data-threadmark-ignore`:

```jsx
<div data-threadmark-ignore>
  <InternalDeveloperToolbar />
</div>
```

Consumers can add selectors for other excluded regions:

```jsx
const ignoredSelectors = [".analytics-internal", "[data-test-fixture]"];

<Threadmark
  projectKey="pk_public_project_identifier"
  ignoredSelectors={ignoredSelectors}
/>
```

Keep the selector array stable between renders. Invalid selectors fail closed and emit `invalid_ignored_selector`.

The same built-in boundaries apply to region and selected screenshot-area captures. Inputs, editable fields, sensitive/ignored regions, iframes, video, embedded objects, and canvases are removed from the DOM-rendered image and their intersecting rectangles are painted with an opaque mask before the markup editor receives a raster. Those redactions are baked into the preview and cannot be removed with markup. These rules do not discover arbitrary unmarked PII, so reviewers must inspect the exact marked-up preview before choosing **Comment ↵**. Capture, redaction, markup, and attachment approval happen locally in browser memory; Threadmark never uploads or persists the image on its own.

Snapshot rendering also fails closed on unusually complex documents: more than 20,000 light/shadow DOM elements, a page dimension above 50,000px, or a page area above 100 million CSS pixels. Feedback remains available without image evidence when this safety budget is exceeded.

Snapshots wait briefly for the host page's fonts and embed available web-font faces so captured text keeps the page's typography. Font assets still follow the same-origin fetch boundary; fonts supplied only from an inaccessible cross-origin stylesheet may fall back in the image. Host applications that need exact evidence should serve those fonts from the same origin or include them as data URLs.

## Page version history

Threadmark can use other deployments of the route under review for **Carry forward** and **Compare with current page** in a thread's ⋯ menu. There is no separate Versions tab. The React package does not call Vercel directly: fetch deployment records in a trusted server route, combine them with per-build feedback counts, and pass the safe result through `pageVersions`. Use immutable deployment URLs rather than mutable branch aliases.

This repository includes a tested, framework-neutral [Vercel host adapter](https://github.com/gtimeyin/threadmark/tree/main/integrations/vercel) that performs the provider request, membership boundary, response reduction, count merge, and unavailable-history merge outside the SDK.

```jsx
<Threadmark
  projectKey="pk_public_project_identifier"
  buildId={currentDeploymentId}
  pageVersions={deployments.map((deployment) => ({
    id: deployment.id,
    buildId: deployment.id,
    url: deployment.immutableUrl,
    label: deployment.label,
    branch: deployment.branch,
    commitSha: deployment.commitSha,
    createdAt: deployment.createdAt,
    state: deployment.state,
    feedbackCount: deployment.feedbackCount,
  }))}
  onPageVersionSelect={(version, { url }) => router.push(url)}
  onFeedbackCarryForward={(feedback, version) =>
    reviewStore.copyToBuild(feedback.id, version.buildId)
  }
/>
```

Threadmark validates HTTP(S) URLs, discards their query and fragment, and applies the active canonical route before navigation. If `onPageVersionSelect` is omitted, the SDK uses `window.location.assign`. Carry-forward is never automatic: the control appears only when the host supplies `onFeedbackCarryForward`, and the host remains responsible for copying the record, enforcing permissions, and preserving evidence.

Protected previews may require a signed-in Vercel session or a server-issued access flow. Retention can also make older deployment URLs unavailable. Mark those records `unavailable` so reviewers can see the history without receiving a broken navigation action. This release intentionally does not iframe deployments or claim a visual diff; backend data, flags, and external services can change even when the frontend build is immutable.

## Environment safeguards

Threadmark is designed for local, preview, and staging environments:

- Local hosts (`localhost`, `*.localhost`, `127.0.0.1`, and `::1`) enable by default unless `enabled={false}`.
- A non-local preview or staging host requires `enabled`, a non-production `environment`, and a matching `allowedHosts` entry.
- `environment="production"` is always disabled in this alpha, even when `enabled` is true.
- Unknown or misspelled environment labels fail closed instead of activating the SDK.
- `projectKey` is a public identifier. Never pass a secret token to browser code.

Wildcard host entries only match subdomains:

```jsx
<Threadmark
  projectKey="pk_public_project_identifier"
  enabled
  environment="preview"
  allowedHosts={["*.preview.example.com"]}
/>
```

`*.preview.example.com` matches `branch.preview.example.com`, but not `preview.example.com`; list the parent host separately if both are required.

## Next.js App Router

Render Threadmark from a Client Component. The package is SSR-safe and creates its Shadow DOM overlay after the browser mounts:

```tsx
"use client";

import {
  Threadmark,
  type ThreadmarkPageVersion,
  type ThreadmarkReviewer,
} from "threadmark-react";

export function ReviewLayer({
  reviewer,
  deploymentId,
  pageVersions,
}: {
  reviewer: ThreadmarkReviewer;
  /** Pass process.env.VERCEL_DEPLOYMENT_ID from a Server Component. */
  deploymentId: string;
  pageVersions: ThreadmarkPageVersion[];
}) {
  return (
    <Threadmark
      projectKey={process.env.NEXT_PUBLIC_THREADMARK_PROJECT_KEY ?? ""}
      reviewer={reviewer}
      enabled={process.env.NEXT_PUBLIC_THREADMARK_ENABLED === "true"}
      environment={process.env.NEXT_PUBLIC_THREADMARK_ENVIRONMENT ?? "preview"}
      buildId={deploymentId}
      pageVersions={pageVersions}
      allowedHosts={["*.vercel.app"]}
      onFeedbackCreate={(feedback) => console.log(feedback)}
    />
  );
}
```

## API

### `<Threadmark />`

| Prop | Type | Purpose |
| --- | --- | --- |
| `projectKey` | `string` | Required public project identifier. |
| `reviewer` | `{ id, displayName, avatarUrl? }` | Authenticated reviewer supplied by the host; stored as annotation attribution. |
| `enabled` | `boolean` | Explicitly enables or disables capture, subject to environment and host safeguards. |
| `environment` | `string` | Environment label. Production is disabled in this alpha. |
| `buildId` | `string` | Optional application build identifier included in feedback. |
| `route` | `string` | Optional canonical route; defaults to `window.location.pathname`. |
| `allowedHosts` | `readonly string[]` | Exact or `*.` wildcard host allowlist. |
| `ignoredSelectors` | `readonly string[]` | Additional consumer regions excluded from selection. |
| `styleNonce` | `string` | CSP nonce for the fallback `<style>` element, used only in browsers without constructable stylesheets. |
| `annotations` | `readonly { feedback, context? }[]` | Authoritative records loaded by the consumer or review service. |
| `pageVersions` | `readonly ThreadmarkPageVersion[]` | Host-supplied immutable deployment records, availability state, and feedback counts for the active route. |
| `videoRecording` | `boolean \| { maxDurationMs? }` | Video feedback is on by default; `false` hides the recorder. `maxDurationMs` defaults to 5 minutes and is clamped to 5 seconds–10 minutes. |
| `sessionReplay` | `boolean \| { bufferMs?, provider?, network? }` | Off by default. Attaches a masked rrweb recording of the moments before a new comment, with console messages, requests (timing, GraphQL operations and errors), and actions. `bufferMs` defaults to 30 seconds (5 seconds–2 minutes). `network: { bodies: true, sanitize? }` also keeps filtered request and response bodies. |
| `nextSteps` | `{ steps, status?, canEdit? } \| steps[] \| null` | The host's next steps checklist; supplying it adds a **Next steps** tab to the Feedback panel. |
| `deviceDetails` | `boolean` | On by default. Records the reviewer's browser, OS, device, screen, language, time zone, display settings, and network estimate on new comments as `feedback.device`. |
| `metadata` | `object \| () => object \| Promise<object>` | App context (feature flags, app version, workspace) for new comments, read when each is posted and stored as `feedback.metadata`. At most 10 KB; credential-named keys are redacted. |
| `onReady` | `() => void` | Called once when the overlay is mounted. |
| `onStatusChange` | `(status) => void` | Reports `disabled`, `ready`, `selecting`, `selected`, `submitting`, `submitted`, or `error`. |
| `onOpenChange` | `(open) => void` | Reports entry to and exit from Review mode. |
| `onTargetSelect` | `(target) => void` | Receives redacted target metadata when a target is added. |
| `onSelectionChange` | `({ captureKind, targets }) => void` | Reports the current redacted selection summary. |
| `onFeedbackCreate` | `(feedback, context) => void \| Promise<void>` | Upserts created annotations, original-comment edits, and reply changes with approved JSON metadata plus in-memory evidence Blobs; async failures keep the draft open. |
| `onFeedbackDelete` | `(feedback) => void \| Promise<void>` | Removes one persisted annotation; rejection keeps it visible. |
| `onFeedbackClear` | `(feedback[]) => void \| Promise<void>` | Removes every persisted annotation; rejection keeps them visible. |
| `onPageVersionSelect` | `(version, { route, url }) => void \| Promise<void>` | Reserved: the overlay doesn't call it today (the Versions tab was removed). `pageVersions` still powers Carry forward. |
| `onFeedbackCarryForward` | `(feedback, version, { route, url }) => void \| Promise<void>` | Explicit host-owned copy into another deployment; providing it enables the carry-forward control. |
| `onPollVote` | `(feedback, optionIds) => PollResults \| Promise<PollResults>` | Stores a poll vote and returns the results; providing it adds **Add a poll** to the composer. |
| `onNextStepDone` | `(step, done) => void \| Promise<void>` | Stores a next step as done or not done; the tick shows at once and a rejection puts it back. Without it, the checklist is read-only. |
| `onNextStepsCopy` | `(steps) => void \| Promise<void>` | Adds **Copy for agent** to the Next steps tab; called from the click, so the host can put its own prompt on the clipboard. |
| `reviewers` | `{ id, displayName, avatarUrl? }[]` | People who can be @mentioned in comments and replies. |
| `onReactionChange` | `(feedback, change) => reactions[] \| Promise<reactions[]>` | Adds emoji reactions to messages; the host stores them and returns the message's reactions. |
| `notifications` | `ThreadmarkNotification[]` | The reviewer's Inbox. Passing an array adds **Inbox** to the Bar (with the unread count) and as a panel tab. Threadmark only shows them. |
| `onNotificationOpen` | `(notification) => void` | An Inbox item was opened. Threadmark opens its thread itself when it's in this project's records. |
| `onNotificationsRead` | `(ids) => void` | Inbox items were read (opened, or Mark all read); mark them read in your store. |
| `dashboardUrl` | `string` | An http(s) URL or same-site path; adds **Open the dashboard** to the More menu. |
| `surveys` | `ThreadmarkSurvey[]` | Questions for people on the site; ones on the current page show at the top of Comments. |
| `surveyResults` | `Record<surveyId, results>` | Answers per survey, for the results view (Export, Share results). |
| `onSurveyPublish` | `(survey) => void \| Promise<void>` | Adds **Ask a question** to Tools and stores what's published. |
| `onSurveyEnd` | `(surveyId) => void` | Ends a live survey from its results. |
| `projectName` | `string` | Shown in Share and in the You menu. |
| `shareUrl` | `string` | The review link in Share, with Copy link. Share says only invited people can open it, after signing in. |
| `members` | `ThreadmarkMember[]` | People with access, shown in Share with their role; `pending` invites show Resend. |
| `onInvite` | `({ entries, role, message? }) => void \| Promise<void>` | Invite people by name or email. With `shareUrl`, adds Share to the panel and the More menu. |
| `inviteSuggestions` | `{ id, displayName?, email?, avatarUrl?, note? }[]` | People suggested while typing in Share, usually your workspace. |
| `onMemberChange` | `(memberId, { role } \| { remove: true }) => void \| Promise<void>` | Makes each person's access editable: Can edit, Can comment, Can view, Make owner (owners only), Remove access. |
| `onResendInvite` | `(memberId) => void \| Promise<void>` | Resend a pending invite. |
| `linkAccess`, `onLinkAccessChange` | — | Ignored since beta.15: reviews are private and there's no public link setting. |
| `faces` | `ThreadmarkFace[]` | Faces people can pick in Your face; their initial is always offered. |
| `onReviewerChange` | `({ displayName, avatarUrl }) => void \| Promise<void>` | Lets people change their face and name (Your face, Your settings). |
| `notificationSettings`, `onNotificationSettingsChange` | `ThreadmarkNotificationSettings`, `(settings) => void` | Notification preferences in Your settings. |
| `onLeaveProject` | `() => void \| Promise<void>` | Adds Leave project to Your settings; it asks once first. |
| `onSignOut` | `() => void` | Adds Sign out to the You menu. |
| `onAiReview` | `({ route, focus, page, signal, report }) => Promise<{ findings, summary?, checked? }>` | Adds **Ask AI to review this page**. Findings stay drafts until someone keeps or dismisses each one. |
| `onAskAi` | `({ element, label, route, question, history }) => Promise<…>` | Adds **Ask AI** (⌘K) to the composer for one element. Nothing posts until someone chooses to. |
| `onAiDismiss` | `(finding, reason) => void` | Hears why an AI finding was dismissed. |
| `onPageReview`, `onPageReviewDismiss` | see `index.d.ts` | A hosted page review (Review this page) whose suggestions are kept one by one. |
| `onPageReviewRequested` | — | Retired in beta.15 and ignored: it posted AI comments without a person choosing them. Use `onAiReview`. |
| `presence` | `{ connect(scope, onMembers, onError) }` | Live cursors and who's on the page, through your own transport (see Presence). |
| `tours`, `onTourSave`, `onTourSendToAi`, `aiConnection`, `onConnectAi` | see Tours | Tour mode: edit tours in place and save them to code. |
| `onError` | `(error) => void` | Reports configuration, duplicate-instance, snapshot-capture, submission, or deletion errors. |

### Utility exports

- `threadmarkTarget(id)` creates a stable target attribute.
- `createFeedbackPayload(options)` creates a normalized payload with the universal top-level `comment` and optional bounded `replies[]`.
- `isLocalHostname(hostname)` identifies supported local hostnames.
- `matchesAllowedHost(hostname, allowedHosts)` checks exact and wildcard patterns.
- `isThreadmarkEnabled(options)` applies the environment activation rules.
- `THREADMARK_TARGET_ATTRIBUTE` is the `data-threadmark-id` attribute name.
- `DEFAULT_ALLOWED_HOSTS` contains the default local host patterns.

Type declarations ship with the package.

If path segments contain customer or record identifiers, pass a templated canonical `route` such as `/customers/:customerId`; removing query strings and fragments alone does not anonymize path parameters.

## Isolation and behavior

- UI is rendered in a fixed Shadow DOM root, so package styles do not alter host layout or controls.
- Only one Threadmark instance may be mounted on a page.
- The compact comment popover is anchored to the current text highlight, element, group, or region and stays within the viewport; screenshot markup returns to the same universal comment flow. Popovers and the screenshot editor contain keyboard focus until they are closed.
- Element outlines follow resize and scroll changes with `ResizeObserver` and viewport listeners; a saved region follows its page coordinates.
- Saved element, text, and grouped annotations re-resolve after DOM mutations and route changes. Missing and ambiguous anchors remain visible through a repair state instead of attaching to a guessed element.
- Selecting an element prevents that click from triggering the host action.
- Keyboard reviewers can Tab to a target and press Enter or Space while Review mode is active.
- Added annotations remain as editable markers. Reopening restores the author-attributed discussion, approved screenshot evidence, and interaction traces supplied in the hydrated record; edits and replies preserve the capture data and reuse the feedback ID so consumers can upsert the result.
- Review controls provide visible keyboard focus and respect reduced-motion preferences.
- Bar, pin, popover, reply, composer, deletion, markup, and toast state changes use short motion tokens to preserve spatial context. Under `prefers-reduced-motion: reduce`, Threadmark removes transitions and animations while keeping every state immediately available.

## Current limitations

- Feedback is not persisted by the package; consumers must store callback records and hydrate them through `annotations`.
- Region and selected screenshot-area evidence are approximate DOM-rendered rasters, not operating-system screenshots. Cross-origin media, frames, WebGL/canvas content, unusual transforms, and unsupported CSS may be omitted or differ from the visible compositor output.
- Region capture supports one region per draft, and there are no manual masks yet.
- Region dragging is pointer-first in this alpha; keyboard region initialization and edge adjustment remain a beta accessibility gate.
- Grouped feedback stores one ordered target group but does not yet create a snapshot per member.
- Interaction capture replays its structured event trace; it does not record video frames or automatically re-execute actions against the host application. Use video feedback for a recording.
- Video feedback records tab pixels as they appear, including typing, unless the reviewer uses **Blur**. Tab capture needs a desktop browser with `getDisplayMedia`; Chromium-based browsers offer the current tab directly, while Safari and Firefox show their full sharing picker. Recordings are WebM or MP4 depending on the browser, and transcription is not included.
- Session replay rebuilds the page from DOM snapshots. Canvas, WebGL, video, cross-origin frames, and closed shadow roots appear blank, and replays of pages with cross-origin stylesheets depend on those stylesheets still being reachable.
- Storage, sign-in, notifications and AI models are not included; the host supplies them through callbacks.
- Same-origin iframes, cross-origin frames, and closed shadow roots are not selection targets.
- Production activation is intentionally unavailable.

## Repository development

Build and verify the package:

```bash
cd packages/react
npm run test
npm run pack:check
```

The test command includes a headless Chromium privacy suite. On a fresh development machine, install its browser runtime once with `npx playwright install chromium`.

Run the standalone consumer fixture:

```bash
cd examples/basic-react
npm install
npm run dev
```

The fixture consumes `threadmark-react` through `file:../../packages/react` and logs every submitted feedback payload in the page.

### Comment screenshots and repinning

Element, text, group, and completed interaction comments automatically prepare a masked local screenshot. It is always attached through `onFeedbackCreate(feedback, context)` when the reviewer chooses **Post**; the composer does not show a preview or an approval checkbox. Region drags keep their preview and are attached automatically as well. Automatic masking covers inputs, editable fields, sensitive and ignored regions, iframes, video, embedded objects, and canvases, but does not detect arbitrary unmarked PII, so mark sensitive areas with `data-threadmark-sensitive`. Capture failures preserve the comment with unavailable evidence metadata. No evidence is sent before posting. Replies reuse the original screenshot.

Persist both the serializable feedback and the Blob sidecar in `context.evidence`. Hydrate both through `annotations` to keep the preview available after reload or target removal. The basic React example uses IndexedDB. The SDK itself makes no network requests; hosting and sign-in remain the consumer’s responsibility.

**Repin comment** is available on existing discussions and is the primary repair action for missing targets. Select one live element, then confirm. Cancellation or a rejected persistence callback leaves the original location unchanged. The same feedback ID, original `target`/`targets`, build, author, replies, and evidence remain intact. `feedback.pin` identifies the current location; `pinHistory` contains previous locations and reviewer/build/time context. Subsequent edits and reloads retain these fields. Consumers should treat this as an update to the existing record, validate membership and reviewer identity server-side, and persist the full normalized record. Repinning does not take or replace a screenshot.

If `onFeedbackCreate` returns an authoritative record when confirming or repinning a location, it must include the requested `pin.target`, route, and build. A stale or altered return leaves the repair action open and reports that the location was not saved, so the reviewer can retry or choose another target.

Coordinate-only region and Pencil pins require repair when a different known build is active; their original evidence remains available. Ordinary element pins continue using conservative stable-ID/path/fingerprint restoration. Missing or ambiguous matches never silently attach to another element.

### The side panel

**Comments** and **Inbox** on the Bar open a 380px dark panel on that view; clicking the one already showing closes it. The panel's tabs are icons, with their names as tooltips and for screen readers. **Comments** lists supplied records for the current project, including other pages and builds; **Inbox** appears when the host passes `notifications`, and **Next steps** when it passes `nextSteps`. With the panel open, a thread opens in the panel's place with "← All comments". Cards show status, author, original screenshot, assignee, replies, and target-repair state. Search includes comment and reply text. The filter icon opens a floating dropdown without shifting the list: toggle resolved comments, your threads, the current page, or targets needing repair; **More filters** includes status, reviewer, page, and original build selectors. Search and applied filters remain active when the dropdown is closed. Selecting a different page navigates to its same-origin path with a thread link. Only current-page pins render on the page. The panel does not fetch other records itself: supply authorized project records through `annotations`. Escape closes the filter dropdown first, then the panel, before leaving comment mode.


### Review workflow and deployment verification

Existing discussions open as a **Comment** popover with **⋯** thread options (Repin, Copy link, Carry forward, deployment comparison, activity history), a **✓** Resolve/Reopen toggle, and close. Browse discussions in the side panel. Each message has its own **⋯** menu with Reply, Edit (original comment), and Delete; replies are posted from the rounded field at the bottom (Enter sends, Shift+Enter adds a line). Reviewers are mentioned inline: typing `@` suggests members from `reviewers` and inserts `@Display Name`, and saving records newly mentioned members in `workflow.mentions`. Clicking a saved screenshot opens the full image. Existing `workflow.assignee` values are preserved but there is no assignment control. Workflow changes use `onFeedbackCreate`; persist the complete record. The SDK does not send notifications; your backend decides who to notify from `workflow.mentions`, and can show them in the Inbox through `notifications`.

**Compare with current page** captures a temporary masked view beside the original screenshot. Mark a fix verified or still needing work for the current build; verification does not automatically resolve the comment. Repair a missing target before capturing a comparison. Repinning preserves the original capture and records the new location separately.

`onFeedbackCreate` may return a canonical `{ feedback, context }` record from your persistence adapter, allowing server-owned IDs and authoritative identities to replace local draft IDs.

## Icon credits

Icons are Threadmark’s own brand set (24px grid, 1.5px stroke), generated into `src/icons.jsx` by `scripts/build-icons.mjs`. The open-pin logo is a separate Threadmark brand asset.

### Capture environment

New comments include optional `feedback.captureEnvironment`: coarse browser/version, operating system, device category, viewport/pixel ratio, online status and available browser connection estimates. It holds no raw user agent, IP address, device model, connection name or high-entropy browser hints; the more detailed `feedback.device` (see [Browser details and app context](#browser-details-and-app-context)) does use client hints for exact versions and the phone model. `deviceDetails={false}` leaves out both. Connection estimates are approximate and may be absent. Metadata is browser-reported context, never an authorization signal. Edits and hydration retain the original context; older comments remain without it. Consumer-managed stores should preserve this field with the original capture data.

### Optional live presence

`presence` accepts a consumer-owned transport with `connect(scope, onMembers, onError)`, returning `publish(cursor)` and `close()`. It is mounted only when Threadmark activation succeeds. Without it, the SDK makes no presence requests and needs no account. Named cursors and the page reviewer count live in the isolated overlay, and cursor movement does not rerender the host page. Stable `data-threadmark-id` anchors align positions across viewports. Untagged content uses document coordinates, so responsive layouts may differ. Hidden tabs disconnect; idle pointers fade; Hide cursors affects local display. Presence never transmits typed values or drafts.

## Built-in page checks

`collectPageReview()` returns the page outline and the built-in checks (unnamed controls, missing image alt text, heading jumps, text below 12px, possible horizontal overflow) without form values, protected content, the overlay or ignored selectors. `onAiReview` receives the same outline as `page`.

> `onPageReviewRequested` was retired in beta.15 and is now ignored, with a console warning. It posted AI comments without a person choosing them. Use `onAiReview`: its suggestions stay drafts until someone keeps or dismisses each one.

`collectPageReview({ route, buildId, ignoredSelectors, signal })` is also exported for consumer-owned command surfaces. It returns `{ version, route, buildId, findings, truncated }` without posting feedback or making network requests.

### Saved-comment restoration performance

Hydrated records are normalized without resolving the DOM. A persistent scheduler matches new or
updated comment IDs in roughly 8 ms slices and shares text, visibility, name and candidate indexes
within a pass. Missing targets receive conservative location suggestions in idle slices; opening a
thread or requesting a location check computes its suggestion immediately. Suggestions still require
reviewer confirmation before a comment is repinned.

Body mutations use a trailing 200 ms debounce. Resolved targets are matched again only when their
subtree changes, an ancestor's relevant attributes change, their element disconnects, or a changed node
adds/removes the same stable ID (to preserve uniqueness checks). Unresolved
comments are reconsidered after other page mutations. Scroll, resize and target resize only update
pin positions. Threadmark's overlay and ignored subtrees do not trigger matching.

Run `npm run benchmark:restoration` from the repository root. The Chromium benchmark builds a
1,600-element page with 60 comments, compares results with the beta.11 implementation at commit
`4ce77ac`, checks incremental invalidation and hydration, and prints exact-matching time, deferred
suggestion time and the longest slice. It requires the repository's Git history and Playwright's
Chromium installation (`npx playwright install chromium`). Performance numbers depend on the machine;
the fixture checks a 150 ms total restoration budget, 50 ms maximum slice and 10 ms unrelated-mutation
matching budget. This changes scheduling only: fingerprint thresholds, suggestion candidate limits,
privacy exclusions and confirmation requirements are unchanged.

### Idle and scroll performance

While review is closed, saved-comment restoration does not observe the page, read target geometry,
match elements or compute suggestions. The Bar still shows what is waiting. Opening
review refreshes targets in slices, including changes made while closed; opening a thread through a
comment link still checks that thread immediately. Explicitly enabled session replay is independent
of this pause.

Scrolling and resizing coalesce positioning into animation frames. Unchanged rectangles keep their
existing snapshot; moving pins update their own DOM geometry without rerendering the root overlay or
the comment list. An open discussion subscribes to its own target rectangle so it stays anchored.

Run `npm run benchmark:idle-scroll` to compare the published beta.12 implementation against the
working source at **60, 200 and 1,000 resolved comments**. It checks closed-review matching and observer
activity, scroll-triggered React renders, unchanged pin writes, positioning duration, and close/reopen
repair behavior. Geometry timings include the scheduler's DOM reads and subscriber writes; they are
not an end-to-end frame-rate measurement. Like the restoration benchmark, it requires Git history
(including the `v0.1.0-beta.12` tag) and Playwright Chromium.

### Optional feature delivery and screenshot allocation

The initial review graph excludes bundled fonts, video UI and styles, tour authoring, the temporary
tour preview player, and replay UI/styles. Fonts register when review opens; the other chunks load
when their feature is used. The production `threadmark-react/tours` entry remains independent of the
review overlay. Consumer builds must serve all emitted chunks, including dynamically imported files.
Optional styles use constructed Shadow DOM stylesheets, with the base stylesheet's nonce preserved
in the fallback path.

Screenshot capture still clones the full layout, applies the same privacy exclusions and burned-in
masks, embeds available host fonts, enforces document/pixel/encoding budgets, and rejects captures
when the page scrolls during rendering. Rasterization now targets the crop directly, avoiding the
viewport-sized intermediate canvas and a second crop-copy canvas. No screenshots or DOM snapshots
are cached across captures. DOM cloning remains the dominant capture cost; smaller canvases mainly
reduce allocation rather than guaranteeing faster capture.

- `npm run benchmark:bundle` measures a minimal production consumer's initial gzip size against
  beta.12 and checks real lazy chunks under strict CSP.
- `npm run benchmark:snapshot` compares pixels, mask metadata, capture time and canvas pixel
  allocations against beta.12 at DPR 1, 1.25 and 2. Canvas pixels are an allocation proxy, not a
  measurement of total browser memory. The fixture includes fractional crop coordinates.

Both comparisons need the `v0.1.0-beta.12` tag in local Git history and Playwright Chromium. Timings
and bundle sizes vary with the consumer, page, browser and machine.

### Large Feedback lists and repeated host updates

Feedback lists above 50 matching comments render a measured window with overscan instead of mounting
all cards and screenshots. Rows retain their original thread numbers and logical list positions.
Search, reviewer/page/deployment/status filters and reply search still cover the entire supplied list.
Arrow keys, Home/End and Tab can reach every row; a focused row stays mounted when scrolled away.
Filtering starts at the first match, while ordinary host edits preserve the list's scroll position.
Off-screen thumbnail Blob URLs are revoked when their rows unmount.

Controlled annotations reuse normalized records by ID, revision and content, including records from
other authorized pages in the project. Poll changes, refreshed evidence URLs and replaced Blobs still
refresh context even without an updated timestamp. Content comparisons also detect edits from hosts
that fail to advance `updatedAt`. Cached records are evicted on removal, scope changes and unmount.
This avoids repeated payload normalization, but comparing supplied records still takes work
proportional to their data size. Search text is cached by normalized payload; thread numbering and
filter options are built once per changed annotation sequence.

Run `npm run benchmark:list-hydration` for 60-, 200- and 1,000-comment fixtures. It checks bounded card
counts, normalization counts on fresh host arrays and individual edits, scroll retention, keyboard
navigation, full-list search/filtering, and thumbnail cleanup. Reported poll duration includes host
JSON copying and browser frame settling; it is not an isolated normalization CPU measurement.

### Message reactions

Supply `onReactionChange(feedback, { messageId, emoji, active })` to enable reactions on comments and replies. Return the saved message's full array of `{ emoji, reviewer: { id, displayName } }` records. Hydrate those records as `feedback.reactions` or `feedback.replies[].reactions`; the SDK renders counts and the current reviewer's pressed state. Supported reactions are 👍, ❤️, 🎉, 👀, and ✅. Each person can add each reaction once, and click again to remove it. The callback should set the requested `active` state rather than blindly toggle, so retries are safe.

Authenticate the actor in your backend; never accept the browser's reviewer identity as authority. Validate that the message belongs to the authorized discussion. Without the callback, saved reactions remain visible but cannot be changed. The SDK makes no network requests itself.

## License

Threadmark is available under the [MIT License](./LICENSE). Third-party software notices are listed in [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
