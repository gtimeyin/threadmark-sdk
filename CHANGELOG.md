# Changelog

All notable changes to Threadmark are documented here. The project follows [Semantic Versioning](https://semver.org/) and is currently distributed through the npm `beta` tag.

## [Unreleased]

- Use Threadmark stories by default across all five frameworks for discovery, authoring, checks and static builds. Existing CSF users can add `--storybook` to scan, preview, build and `check --stories`. Reviewed source generation also offers CSF export. Threadmark stories always use the local runner.
- Publish interactive MDX guides in all five frameworks.
- Use `mountThreadmark` from `threadmark-react/overlay` to add feedback to any browser app without installing React peers. The optional entry bundles its own renderer and retains the existing activation rules.
- Include shared components with consumers beside their definition and in another file. Improve automatic preview inference for geometry, indexed records, context collections, dates, structured errors and responsive layouts.

- Scan, preview, check and build libraries of Vue, Svelte, Angular and Web Components alongside React. Use each project's own runtime, generated controls, native markup and saved variants.

## [0.1.0-beta.16] — release candidate

- Discover local React Storybook stories and load selected args, render functions and decorators in an isolated canvas. Keep automatic previews independent of story imports.
- Run React play tests with project decorators, globals, loaders and frame-local MSW handlers. Inspect named steps, pause, advance and resume. Return failures to CI.
- Read static Storybook discovery patterns and local CSF factories. Improve automatic previews for plain JSX, class components, workspace packages, collections, routing, Redux and overlays.
- Run `components check` in CI with separate automatic and Storybook reports, optional axe checks and visual baselines.
- Build versioned interactive websites for static hosting and author MDX guidelines with live compositions.
- Check visual baselines across Chromium, Firefox, WebKit, themes, viewport sizes and exported variants. Opt into reviewed local CSF creation with `--write-stories`.

- Generate prop tables and JSX usage examples in Docs. Run local axe checks and compare saved viewport screenshots pixel by pixel.
- Export a standalone HTML library of selected snapshots. Collect comments, approvals and change requests offline, then import feedback for the matching snapshots.

- Follow child props, array transformations, simple contexts, callback results and DOM references in automatic previews. Use `components preview --no-setup` to skip a project's optional preview file.
- Infer parallel async results through component state, size container queries to the available width and generate local playback data for detected rrweb players.

- Infer JavaScript sample data, support project preview providers, and add JSON, color, icon and callback controls. Named variants preserve props, parent, viewport and background locally.

- Add `npx threadmark-react@0.1.0-beta.16 components scan` (experimental). It lists the React components a project shares, their options, how often and where each is used, plain HTML beside them, and the project's design tokens, then saves `threadmark.components.json`. It works with internal components and shadcn, runs no project code and uploads nothing.
- Add `npx threadmark-react@0.1.0-beta.16 components preview` (experimental). It shows those components live on a local page, with controls and preview widths, starting from values the project already uses, so there are no stories to write. It needs Vite in the project, works with Next.js too, writes nothing in the project, and refuses API calls and requests to other sites. The list can be grouped by folder, file, name, type, page or how much each component is used, and switched between component folders. Tabs beside the components show the project's colors, typography, spacing, sizes, radius, shadows and motion from its CSS variables. Threadmark's dashboard can show it on a project's Components tab; other sites can't.

## [0.1.0-beta.15]

The review overlay is rebuilt on the November brand, and gains surveys, an Inbox, sharing, AI review, a link to your dashboard, and layouts for phones and tablets. This release also carries the SDK changes from the unpublished beta.14.

### Changed — please read before upgrading

- **New look.** The overlay uses the brand palette (Forest `#035D47`, Orange `#F15722` pins and focus ring, Lime `#E0F354` actions on dark chrome), Geist only, 6 / 8 / 16px radii and the Threadmark icon set. The launcher and toolbar are replaced by one dark **Bar** at the bottom of the page: grip, **Tools**, **⋯ More**, **Comments** and **Inbox**, the same at rest and while commenting.
- **Polls are attached to comments.** The composer no longer has Comment / Question / Poll tabs. With `onPollVote`, it shows **Add a poll**; new comments carry `ask: { kind: "poll", … }` or no `ask`. Comments saved with `ask: { kind: "question" }` still load and show a "Question" label.
- **Polls show results after you vote.** Pick one shows results straight away, Pick any after **Done**, and you can change or take back your vote. The Activity list hides shares until you've voted.
- The panel's **Versions** tab is gone. `pageVersions` still powers **Carry forward** and **Compare with current page** in a thread's ⋯ menu.
- `@solar-icons/react` and the Bricolage font are no longer dependencies.
- Wording says "comment", not "annotation", throughout the overlay, including its button labels and messages ("Open comment 3", "Stop commenting (Esc)", "Threadmark comment tools"). The panel's first tab is **Comments** (it was Activity), matching the Bar button.
- **`onPageReviewRequested` is retired and ignored**, with a one-time console warning. It posted AI comments without a person choosing them. Use `onAiReview`, where suggestions stay drafts until someone keeps or dismisses each one. `collectPageReview()` is unchanged.
- **Share says reviews are private.** The "Anyone with the link can…" setting is gone: Share says only invited people can open the link, after signing in. `linkAccess` and `onLinkAccessChange` are ignored. **Can edit** can now be granted when inviting and from someone's access menu.
- **Ask a question** (surveys) has its own icon and no longer uses the word "poll": its answer type is **Choice**. **Add a poll** in the composer is the only poll.
- The **Comments** badge counts the whole project at rest and while commenting, and "new" means comments you haven't seen by id, cleared whenever the Comments panel opens.

### Added
- **SDK, your backend, or Cloud** (decided 2026-11-15): the README opens with which features work with just this package, which need your backend, and which come with Threadmark Cloud. On local hosts, Threadmark logs once which people features are on and what each of the others needs.
- Inbox notifications understand the kinds a review service sends besides replies and mentions: `comment` ("left a comment"), `video` ("posted a video"), `reopened` ("reopened a thread") and `poll` ("started a poll"). Unknown kinds still read as "left a note".
- The idle Bar is now the same bar as comment mode: grip, **Tools**, **⋯ More** | **Comments** with its count, **Inbox** with its unread count | a shrink dot where comment mode has Close. Tools and More start commenting with that menu open, and in comment mode the Tools button turns Lime so you can tell the two apart. C starts commenting from the resting Bar too, except while typing or when the Bar is hidden on the page. The message ("Sam mentioned you · on Home", "All caught up") and the ⌘⇧F key hint are gone; the shortcut still works and the Comments button's accessible name still says what is waiting.
- The Bar drops its standing "Click anything, or select text · Esc" hint. It shows a hint only while something is happening: several elements selected, a drag, or a repin.
- **Comments** and **Inbox** buttons on the Bar replace the single Feedback panel button. Each opens the panel on its own view, and clicking the one already showing closes it. Inbox appears when the host passes `notifications` and carries the unread count. Next steps stays a tab inside the panel.

- **Composer and threads** (board 01): one dark card with what you picked, the text, @ to mention, the poll tool and a Lime send. ↵ posts, Shift+↵ adds a line. Replies get the same @ button. With the panel open, a thread opens in the panel's place with "← All comments".
- **Delete with Undo:** a comment without replies goes straight away with "Comment deleted · Undo"; threads with replies, and replies, still ask first. You can edit your own replies.
- **Side panel** (board 05): Activity, **Inbox** and Next steps in a 380px dark panel. The Inbox takes `notifications`, `onNotificationOpen` and `onNotificationsRead`, with Unread / All, Today and Earlier, and "Sam replied to your comment" lines.
- **Surveys** (board 03): **Tools → Ask a question** builds a poll, scale or open question for a page. The new production-safe entry `threadmark-react/surveys` (`<ThreadmarkSurveys>`) shows them to visitors and sends answers to `onAnswer`. Results sit at the top of Activity with Export (CSV) and Share results.
- **Sketching** (board 02): one Capture bar with Box (B), Pen (P), Whole view (W) and three colours. The box resizes and moves until you sketch, and "Esc back to drawing" keeps your strokes.
- **Video** (board 02): a new setup card, a 3-2-1 countdown (`videoRecording.countdownSeconds`), a recorder bar with Moment, Blur and Draw, and a review step to title, trim and post. Posted videos show Summary, Transcript, Chapters and Steps from host-written `video.notes`.
- **You** (board 08): a You menu, a face sheet (host-supplied `faces`), Your settings and Leave. New props: `faces`, `notificationSettings`, `projectName`, `onReviewerChange`, `onNotificationSettingsChange`, `onLeaveProject` and `onSignOut`.
- **The Bar, your way** (board 09): drag it to one of six spots, shrink it to a dot (⌘.) or hide it on a page. Choices are saved per browser. A shortcut sheet opens with ?.
- **Share** (board 04): copy the review link, set link access, and invite people as chips with a note and roles. New props: `shareUrl`, `linkAccess`, `members`, `inviteSuggestions`, `onInvite`, `onMemberChange`, `onResendInvite` and `onLinkAccessChange`.
- **Your dashboard** (`dashboardUrl`): **Open the dashboard** in the More menu. Sending a comment to GitHub, Linear or Slack lives there, not in the overlay. Links your backend adds to `feedback.links` (such as "GitHub #482 · Open") show on the thread.
- **Tours** (board 06): a restyled player and Tour mode, a Save sheet with **Send to your AI** (`aiConnection`, `onTourSendToAi`, `onConnectAi`), and a preview bar that follows each step.
- **AI review** (board 12): "Ask AI to review this page" gives draft findings with AI pins (Post one, Post all, or Dismiss with a reason). **Ask AI** (⌘K) answers about one element. Your host supplies the model through `onAiReview`, `onAskAi` and `onAiDismiss`. Posted findings are marked "From an AI review". The beta.14 `onPageReview` flow is included.
- **Phones and tablets** (board 11): bottom sheets and 44px targets on phones, and a drawer on touch tablets in portrait.
- **Live presence and emoji reactions** (`onReactionChange`).
- **Private AI suggestions** (`onPageReview`, `onPageReviewDismiss`): **Tools → Review this page** shows suggestions only to the person who asked; keeping one posts it as their comment with `source: "ai_review"` and `feedback.aiReview`. It takes precedence over `onPageReviewRequested`.
- **`threadmark-react/capture`**: payload, privacy, device, canvas-replay and replay-timeline helpers for servers, extensions and dashboards. Importing it starts no capture.
- Session replay passes `sessionReplay.canvas` options through, and `data-quality-block` / `data-quality-mask` are treated as private.
- From beta.14:
  - **Upload progress:** `onFeedbackCreate` gets a third argument with `onUploadProgress`, and Post shows "Uploading N%".
  - **Browser details** on `feedback.device` (turn off with `deviceDetails={false}`).
  - **App context** through `metadata`.
  - **Canvases in session replays** (`sessionReplay={{ canvas: true }}`).
  - **Opt-in request and response bodies**, plus GraphQL errors and timing phases.
  - **Video blur and drawing.**
  - Support for other session tools' privacy markers.

### Fixed

- Busy pages no longer hang when review is open (from beta.14).
- Composer extras such as the poll editor and the playback attachment are styled from the start, not only after a video feature loads.
- Typing fast in the composer no longer drops a key.
- Typing in a poll answer no longer jumps to the question when the composer moves.
- Thumbnails only show real screenshots.
- Esc closes only the innermost sheet or menu.
- The Tools and More menus open above the side panel instead of under it.
- The side panel header no longer overlaps itself when Inbox and Next steps are both present: its tabs are now icons, with their names kept as tooltips and for screen readers.
- Next steps rows in the dark panel hover as flat, edge-to-edge rows instead of rounded light-theme cards.
- Tools and More open below a Bar snapped to a top spot, instead of off the top of the window.
- Only a comment's author is offered Edit on the first comment of a thread (replies already worked this way).
- ⌘⇧F and ⌘. no longer throw away an unsaved comment: they ask first, as Esc does. During an interaction recording they do nothing; Stop ends it.
- The resting Bar's Comments button opens Comments, not Next steps when that was the last tab used.
- Pick any polls keep quick picks: choosing A then B before the host answers sends [A] then [A, B], not [B]. A failed vote puts the saved vote back.
- Esc no longer discards an interaction recording; it belongs to the page being recorded (for example to close its own dialog). Cancel and Stop end it.
- Leaving or reloading the page while a video is recording, or before it's posted, asks first.
- Closing an AI review with suggestions nobody kept or dismissed asks once before dropping them.

### Security and privacy
- **Video records this tab only.** Firefox and Safari let people share a window or their whole screen even when the tab is asked for. Threadmark now checks what was shared and stops anything that isn't a tab before a frame is recorded, saying why. Engines that don't report what was shared are still allowed.
- **Session replay masks editable regions.** Text typed into rich-text editors and other `contenteditable` areas was recorded in clear; it is now masked like form fields, as screenshots already did.
- **Survey export can't run formulas.** Written answers starting with `=`, `+`, `-` or `@` get a leading apostrophe so Excel and Sheets show them as text. The file now starts with a UTF-8 marker so Excel reads accents and other non-ASCII text correctly.

- Tour steps' `page` and `showTo.path` must be paths on the same site. Protocol-relative values such as `//other.site`, backslashes, and control characters now fail validation (in `validateTour` and `tour.schema.json`), so a tour file can't hand the host's router an off-site address.
- Tour `theme` values that could load a resource or break out of a CSS value, such as `url()`, `image-set()`, CSS escapes, or comments, are now ignored.

### Fixed (tours)

- `threadmark-react/tours` works in Next.js App Router Server Components: `threadmarkTarget()`, `validateTour()`, and `defineTour()` are no longer marked `"use client"`. Only the player chunk is, so `<ThreadmarkTours>` still renders from Client Components. The CLI and Vite plugin bundles no longer carry the directive either.

### Tests

- The tour player is tested under a strict Content Security Policy (no inline styles or scripts, no connections), including the `styleNonce` fallback for browsers without constructable stylesheets. The tours bundle guard now also forbids HTML injection, runtime code loading, and every network or navigation API.

## [0.1.0-beta.13] — 2026-10-29

### Performance

- Suspend restoration work while review is closed and update marker geometry without React scroll renders.
- Load optional video, replay, tour, and font resources on demand.
- Rasterize screenshot crops directly to reduce canvas allocation.
- Virtualize large feedback lists and reuse unchanged hydrated annotations.
- Add browser benchmarks for 60, 200, and 1,000 comments, bundles, and screenshot allocation.

## [0.1.0-beta.12] — 2026-10-29

### Added

- Experimental `threadmark-react/tours` entry with `<ThreadmarkTours>`, a product-tour player for production. Tours are validated data files (`tour.schema.json`, `defineTour`, `validateTour`) whose steps point at stable target ids. The player handles who sees a tour and when, saved progress (in the browser or through `onProgressChange`), tours across pages, waiting for elements without guessing, bottom sheets on phones, keyboard and screen-reader support, theming, events, and notes. It never loads the review overlay, captures nothing, and makes no network requests. Package tests enforce that and a 13 KB minified-and-gzipped budget (about 12 KB today).
- The basic React example has a "Take the tour" button that plays a three-step tour.
- Tour mode in the review overlay (**Build a tour**): click elements to add steps, edit and reorder them, set who sees a tour and when, try the draft with the real player, and copy it or save it through the new `onTourSave` callback. `<Threadmark>` also accepts `tours`. Untagged elements get a suggested stable id and snippet instead of a step.
- `threadmark-react/vite`: a dev-server-only Vite plugin (`threadmarkTours()`) that lets Tour mode's **Save to code** write tour files into the project, paired with `saveTourToDevServer` for `onTourSave`. It updates the existing file for a tour id or creates `tours/<id>.tour.json`, accepts only same-origin requests with its own header and valid tours, and writes atomically inside the project.
- Comments on tour steps: **Comment on this step** in Tour mode posts ordinary feedback with a new `tourStep: { tourId, stepId }` field, and each step shows its comment count and threads.
- `npx threadmark tours check` validates every tour file and confirms each step's target still exists in the code. It exits with 1 for CI when a tour is invalid or a target is missing, and has `--root` and `--json` options.

### Improved

- Saved-comment restoration caches visible text, names, visibility and fallback identities within a pass; hydration no longer resolves targets or repeats matching for observer setup.
- Match new or updated comments incrementally in approximately 8 ms slices. Body mutations use a 200 ms trailing debounce, while scrolling and resizing only reposition pins. Preserve stable-ID uniqueness checks when matching nodes are added or removed.
- Compute missing-target suggestions in idle slices, with immediate checks when opening or repairing a thread. Matching thresholds, privacy exclusions and confirmation requirements remain unchanged.
- Add `npm run benchmark:restoration`: a 1,600-element, 60-comment browser fixture that compares beta.11 results and checks timing, mutation invalidation, hydration and idle fallback.

## [0.1.0-beta.11] — 2026-10-21

### Added

- Next steps: with `nextSteps`, the Feedback panel gets a **Next steps** tab with progress, status, tags, and the quotes behind each step (which open their threads). `onNextStepDone` ticks steps (shown at once, put back if the host rejects) and `onNextStepsCopy` adds **Copy for agent**. Steps are shown as plain text; the SDK never loads or stores them.
- New comments include `feedback.captureEnvironment`: coarse browser and version, operating system, device category, viewport and pixel ratio, online status, and the browser's connection estimates. No raw user agent, IP address, device model, or high-entropy hints are collected, and edits keep the original context.

### Changed

- The review toolbar is now grip, a feedback tools menu, a **More actions** menu, **Feedback**, and Close. The tools menu holds Comment, Sketch on a screenshot, Record an interaction, and Record a video; More holds Pause animations, Hide comment pins, Copy as Markdown, Repair lost comments, and Clear all. Both menus support arrow keys, Home, End, and Escape.
- Tool shortcuts: <kbd>C</kbd> Comment, <kbd>S</kbd> Sketch, <kbd>R</kbd> Record an interaction, <kbd>V</kbd> Record a video. **Copy as Markdown** moves from <kbd>C</kbd> to <kbd>Shift</kbd>+<kbd>C</kbd>. <kbd>X</kbd> opens the More menu to show its clear confirmation.
- The screenshot-area and video setup steps say **Back to Comment** instead of Cancel.
- Functional icons use Solar Linear (`@solar-icons/react`, exact-pinned) instead of Lucide; `lucide-react` is no longer a dependency. The Threadmark logo is unchanged.

### Fixed

- A saved playback whose URL can't be loaded shows an error instead of an empty player, and closing a playback cancels its download.

## [0.1.0-beta.10] — 2026-10-18

### Fixed

- Sanitize replay URL metadata and snapshot/mutation URLs before buffering; scrub console credentials and error stacks.
- Prevent recursive full snapshots at the replay event limit and restore browser instrumentation after recorder startup failures.

### Added

- Video feedback: **Record video feedback** records the current tab with voice and a draggable camera bubble, or voice (and camera) with a pointer track when tab capture is unavailable or declined. A cursor halo and click ripples show the pointer in the video, and voice recordings can be replayed over the live page with a ghost cursor that carries the reviewer's camera or initials. The recording is delivered as a `recording` evidence Blob with `feedback.video` metadata, a pointer track, and the same privacy-safe step timeline as interaction traces. Configure or disable it with the `videoRecording` prop.
- Markdown export lists each video's timed steps with stable target IDs.
- Session replay: with `sessionReplay`, Threadmark keeps a masked rrweb recording of the last 30 seconds and attaches it to new comments, with console errors and failed requests. Reviewers can preview or remove it before posting, and saved threads open it in a player with Console, Network, and Actions tabs. It is delivered as `replay` evidence with a `feedback.replay` summary. Every form value is masked, sensitive and ignored regions are blocked, request URLs keep only query names, and bodies and headers are never captured. Console messages and error stacks are scrubbed of credentials, keys, emails, long hex or base64 runs, and URL query values before they are kept. `provider` lets a host supply its own recorder.
- Questions and polls: with `onPollVote`, the composer offers Comment, Question, and Poll. Polls have 2–8 answers with stable ids (optionally several per person); reviewers vote in the thread and see who chose what, and resolving a poll closes it. Votes stay host-owned: `onPollVote` stores the vote and returns the results, which the host supplies back as `context.poll`.
- Hosts can supply stored evidence as `{ id, url }` (for example a signed storage URL) instead of a Blob. Threadmark displays it and passes it back unchanged when the thread is saved again.

### Changed

- Tab video records at about 1.2 Mbps, camera-only video at 0.8 Mbps, and audio at 96 kbps, so a 5-minute recording stays under common 50 MB upload caps.
- The overlay loads its styles through a constructed stylesheet and its fonts as binary data, so it works under strict Content Security Policies without `'unsafe-inline'`. `styleNonce` now applies only to the fallback `<style>` element in browsers without constructable stylesheets.
- `rrweb` 2.1.6 is a new, exact-pinned dependency. It loads on demand, only when `sessionReplay` records or a saved replay is opened.

### Fixed

- Interaction recordings that contain no element steps now re-anchor to the page instead of always reporting **Target needs repair**.
- Interaction steps that change a form field are labelled "Changed a form field" instead of "Changed page".

## [0.1.0-beta.9] — 2026-09-28

### Fixed

- Screenshot evidence now waits briefly for page fonts and embeds available web-font faces, preserving host-page typography without crossing the same-origin asset boundary. Existing saved images are unchanged.

## [0.1.0-beta.8] — 2026-09-28

### Added

- Comments whose element changed on a new deployment show a dashed suggested location with the original and current label; **Confirm location** saves it as a repin with history and **Choose another** starts a manual repin.
- Comments whose element was removed stay on the page as a faded ghost marker and outline at the last known position, labelled with their original build. Element targets now record `pageBounds` for this. Region and Pencil comments from another build use the same treatment instead of disappearing.
- Scrolling only repositions markers; target matching reruns when the page changes.

### Changed

- Maintain the SDK's public source in `gtimeyin/threadmark-sdk`, with matching npm repository metadata and tokenless GitHub Actions publishing. Public Git history starts with this release; earlier npm releases are retained without importing private prototype history.
- Move the review overlay onto the Threadmark brand: forest and proof coral on paper for the Feedback panel and page marks, mint and coral-on-dark for the dark toolbar, composer and threads; buttons use a 10px radius instead of pills. Geist, Geist Mono and Bricolage Grotesque (latin subsets) are bundled and registered under `Threadmark`-prefixed names, so the overlay makes no font requests and never overrides the host app's fonts.
- Give the Comments/Versions side panel a translucent glass surface, with higher-contrast text and solid accessibility/browser fallbacks.
- Remove the unused footer gap below the Reply field in saved comment popovers.
- Open comment filters in a floating dropdown with checkmarked quick filters, detailed filters, outside-click dismissal, and keyboard focus restoration, without shifting the list.
- Unified comment browsing and deployment history in the Feedback panel's Comments and Versions tabs, with compact search and filter controls.
- Simplified saved discussions with per-message actions, inline editing, inline mentions, a rounded reply composer, and a separate deployment comparison dialog.
- Automatically attach masked snapshots when comments are submitted; ordinary comment composers omit the snapshot preview and attachment checkbox, while region and Pencil captures retain their in-context previews.

### Fixed

- Closing or cancelling a new comment now uses the same discard confirmation as Escape and outside clicks; closing a saved thread protects unsent replies and edits too.
- Reply and edit drafts survive message-mode changes. Cancelling reply targeting keeps typed text, and cancelling or saving an inline edit restores the previous reply draft.
- Deployment comparison traps keyboard focus, makes the background inert while open, and restores focus to thread options when closed.
- Narrow toolbars scroll only secondary tools, keeping Feedback, Close, and the grouped-selection Comment action visible at 320px.
- Interaction traces no longer record Space (or Enter in multi-line fields) typed into editable fields, which revealed word and line counts.
- Records returned by `onFeedbackCreate` are normalized like hydrated records. A host-assigned ID is adopted, local evidence is kept when the host omits `context`, and a malformed record keeps the local one instead of breaking the overlay.
- Changing `environment`, `enabled`, `allowedHosts`, `ignoredSelectors` or `styleNonce` after mount no longer clears markers supplied through `annotations`.
- A malformed `workflow.history` entry no longer hides the whole discussion; workflow history is capped at the newest 200 entries and pin history at 50.
- Comments without an author are no longer labeled "You" when no `reviewer` is set.
- Copied annotation links contain only the page path and the `threadmark` parameter, so other query parameters and fragments (such as share tokens) are not shared.
- Type definitions now match runtime values for `pin` (may be `null`), snapshot `capture.bounds` (optional) and `createFeedbackPayload`'s `buildId` (accepts `null`).
- Repinning a comment that covers several elements now says how many targets it has and that the pin moves to one element, instead of reducing the group silently.
- Deployment comparison scrolls the target into view and refuses to capture when it cannot be fully visible, so **Mark fix verified** never follows a blank or off-screen crop.
- Building a multi-selection no longer starts a full-page comment snapshot on every additive click; the snapshot is captured once when the composer opens.
- Saved targets with a recorded accessible name or visible text only re-anchor to an element whose name or text still matches; structural look-alikes now show **Target needs repair** instead of silently moving the comment.

## [0.1.0-beta.6] — 2026-09-01

### Added

- Version 1 provider-neutral hosted-service contract for future Jira, Linear, and additional issue-tracker adapters.
- Host-driven page version history with immutable same-route deployment navigation, per-build feedback counts, unavailable states, and explicit comment carry-forward callbacks.
- Framework-neutral, server-only Vercel deployment adapter with authenticated project resolution, safe response mapping, rate-limit/error handling, and persisted unavailable-history merging.

## [0.1.0-beta.5] — 2026-09-01

### Added

- Privacy-safe, in-page interaction trace recording and non-destructive timeline playback.
- Public `/about` explainer with integration guidance and a Jira/Linear connector roadmap.
- Open-source contribution and security guidance.

### Changed

- Split the SDK controller and rendered overlay into separate internal modules without changing the public API.
- Aligned screenshot attachment, thread deletion, interaction capture, and storage documentation with the implemented experience.
- Standardized the product prototype on Lucide icons and removed the Phosphor and React Icons dependencies.

## [0.1.0-beta.4] — 2026-08-28

### Added

- Threaded replies in the anchored annotation discussion.
- Impact-aware confirmation for deleting a reply or complete annotation.
- Browser coverage for reply, deletion, and persistence flows.

### Changed

- Preserved the original annotation author while recording the active editor.
- Refined the compact comment composer and selected-context disclosure.

## [0.1.0-beta.3] — 2026-08-26

### Changed

- Matched the comment popover to the refined Figma component states.
- Moved selected context into a closed-by-default disclosure.
- Tightened action, focus, spacing, and metadata styling.

## [0.1.0-beta.2] — 2026-08-19

### Added

- Reviewer attribution in feedback payloads.
- Author and last-editor metadata restoration.

## [0.1.0-beta.1] — 2026-08-17

### Added

- First public beta of `threadmark-react`.
- Element, text, grouped-target, region, and selected-area screenshot annotations.
- Client-side screenshot masking and in-page markup tools.
- Consumer-owned persistence callbacks, hydration, deep links, and conservative target restoration.
- Package, SSR, browser interaction, npm tarball, example application, and CI verification.

[Unreleased]: https://github.com/gtimeyin/threadmark-sdk/compare/v0.1.0-beta.16...HEAD
[0.1.0-beta.16]: https://github.com/gtimeyin/threadmark-sdk/compare/v0.1.0-beta.15...v0.1.0-beta.16
[0.1.0-beta.15]: https://www.npmjs.com/package/threadmark-react/v/0.1.0-beta.15
[0.1.0-beta.11]: https://github.com/gtimeyin/threadmark-sdk/tree/v0.1.0-beta.11
[0.1.0-beta.10]: https://github.com/gtimeyin/threadmark-sdk/tree/v0.1.0-beta.10
[0.1.0-beta.9]: https://github.com/gtimeyin/threadmark-sdk/tree/v0.1.0-beta.9
[0.1.0-beta.8]: https://github.com/gtimeyin/threadmark-sdk/tree/v0.1.0-beta.8
[0.1.0-beta.6]: https://www.npmjs.com/package/threadmark-react/v/0.1.0-beta.6
[0.1.0-beta.5]: https://www.npmjs.com/package/threadmark-react/v/0.1.0-beta.5
[0.1.0-beta.4]: https://www.npmjs.com/package/threadmark-react/v/0.1.0-beta.4
[0.1.0-beta.3]: https://www.npmjs.com/package/threadmark-react/v/0.1.0-beta.3
[0.1.0-beta.2]: https://www.npmjs.com/package/threadmark-react/v/0.1.0-beta.2
[0.1.0-beta.1]: https://www.npmjs.com/package/threadmark-react/v/0.1.0-beta.1
