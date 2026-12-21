import type { Finding } from '@clear-a11y/core';
import { fixtureHarness, type OpenFixtureOptions } from '@clear-a11y/test-utils';
import { createAtEngine } from '../src/index.js';

/**
 * The fixture harness and a scan helper for one integration test file. engine-at's integration
 * tests are split over several files so CI can run them in shards (`vitest --shard`); each file
 * starts its own harness and closes it when the file is done.
 */
export function atFixtures() {
  const harness = fixtureHarness();
  afterAll(() => harness.close());
  const scan = async (path: string, options?: OpenFixtureOptions): Promise<Finding[]> =>
    createAtEngine().run((await harness.open(path, options)).ctx);
  return { harness, scan };
}
