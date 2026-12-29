import type { ThreadmarkProps } from "./index.js";
export type { ThreadmarkProps, ThreadmarkFeedback } from "./index.js";

export interface ThreadmarkOverlay {
  /** Merge changes into the current options without replacing the overlay. */
  update(changes: Partial<ThreadmarkProps>): void;
  /** Remove the overlay, event handlers and media listeners. Safe to call twice. */
  unmount(): void;
}

/** Call once in the browser after the application mounts. */
export declare function mountThreadmark(options: ThreadmarkProps): ThreadmarkOverlay;
