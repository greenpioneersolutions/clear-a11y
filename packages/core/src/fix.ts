import { z } from 'zod';
import { TierSchema } from './finding.js';

/**
 * Fix pull requests (ADR 0023): `clear-a11y fix` drafts patches for repo findings that have a
 * source location, verifies each one with a retest in a scratch copy of the repo, and writes
 * `.patch` files or opens draft pull requests. This is the `fix` section of the config file.
 * Off by default; credentials are never part of it.
 */
export const FIX_MAX_PER_RUN = 50;

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const REPO_SLUG = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export const FixConfigSchema = z
  .object({
    enabled: z
      .boolean()
      .default(false)
      .describe(
        'Turns on drafting patches with `clear-a11y fix`. Off by default: drafting sends source snippets to the configured AI provider, so a team turns it on in its config file. Without it, `clear-a11y fix` only lists the fixable findings.',
      ),
    maxFixes: z
      .number()
      .int()
      .min(1)
      .max(FIX_MAX_PER_RUN)
      .default(10)
      .describe(
        `Most findings one run drafts a patch for (at most ${FIX_MAX_PER_RUN}). Same as \`--max\`.`,
      ),
    tiers: z
      .array(TierSchema)
      .min(1)
      .default(['violation', 'likely'])
      .describe(
        'Tiers to draft fixes for. `needs-review` findings need a person to confirm the barrier first, so they are left out by default.',
      ),
    contextLines: z
      .number()
      .int()
      .min(3)
      .max(80)
      .default(20)
      .describe('Lines of source shown before and after the finding’s line.'),
    maxChangedLines: z
      .number()
      .int()
      .min(1)
      .max(200)
      .default(30)
      .describe(
        'Largest patch kept, in added plus removed lines. Accessibility fixes are small; a bigger patch is dropped.',
      ),
    github: z
      .object({
        repo: z
          .string()
          .regex(REPO_SLUG, 'fix.github.repo must look like owner/repo')
          .optional()
          .describe(
            'Repository for draft pull requests, as `owner/repo`. Default: read from the `origin` remote.',
          ),
        tokenEnv: z
          .string()
          .regex(ENV_NAME, 'must be an environment variable name')
          .default('GITHUB_TOKEN')
          .describe(
            'Environment variable with a GitHub token (contents: write and pull requests: write). Never stored in the config file.',
          ),
        apiUrl: z
          .string()
          .refine((v) => /^https:\/\/[^\s/]+[^\s]*$/i.test(v), {
            message: 'fix.github.apiUrl must be an https URL',
          })
          .default('https://api.github.com')
          .describe(
            'GitHub REST API URL. Change it for GitHub Enterprise Server (`https://github.example.com/api/v3`).',
          ),
        base: z
          .string()
          .optional()
          .describe(
            'Branch the pull requests target. Default: the repository’s default branch. Fix branches are always new `clear-a11y/fix/…` branches; nothing is pushed to the base branch.',
          ),
        labels: z
          .array(z.string().min(1).max(50))
          .default(['ai-suggested', 'accessibility'])
          .describe('Labels on each draft pull request.'),
      })
      .prefault({})
      .describe('Draft pull requests with `clear-a11y fix --pr`.'),
  })
  .prefault({})
  .describe(
    'Drafting fixes for repo findings with `clear-a11y fix`: off by default, verified by retest, written as `.patch` files or draft pull requests. Never pushes to the default branch and never merges. See Fix pull requests.',
  );
export type FixConfig = z.infer<typeof FixConfigSchema>;
export type FixConfigInput = z.input<typeof FixConfigSchema>;
