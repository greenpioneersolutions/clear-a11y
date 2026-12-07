import type { Finding } from '@clear-a11y/core';
import type { ScreenContext } from '@clear-a11y/device';

/** One native check: a pure function of the captured screen. */
export type NativeCheck = (ctx: ScreenContext) => Finding[] | Promise<Finding[]>;
