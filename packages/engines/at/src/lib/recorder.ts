/**
 * The announcement recorder lives in `@clear-a11y/browser`, so the screen-reader persona in
 * `@clear-a11y/ai` can listen to the same announcements without importing this engine.
 */
export { installAtRecorder } from '@clear-a11y/browser';
export type {
  Announcement,
  AtRecorder,
  ChangedElement,
  FocusInfo,
  FocusKind,
  InsertedRegion,
  Politeness,
  ProbeReport,
} from '@clear-a11y/browser';
