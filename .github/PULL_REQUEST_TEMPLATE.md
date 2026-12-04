## Summary

<!-- What changed and why? Keep this focused and user-oriented. -->

## Related issues

<!-- Use a closing keyword (`Fixes #123`, `Closes #123`, or `Resolves #123`) to link the issue and close it when the PR merges. A merge into `master` (the default branch) closes it natively; a merge into `dev` is closed by the close-linked-issues workflow. Use `Refs #123` to link without closing the issue. Include each issue reference once. -->

-

- [ ] I checked that no other open pull request already targets these issues, and I claimed them in a comment first (see [Claim an Issue Before You Start](../CONTRIBUTING.md#claim-an-issue-before-you-start)).

## Type

- [ ] Feature
- [ ] Fix
- [ ] Refactor
- [ ] Docs
- [ ] Chore

## Areas

<!-- Add one or more labels like: area: reader, area: storage, area: sidebar -->

## User Impact

<!-- If user-facing, list 1-3 bullets. If not user-facing, say "No direct user impact". -->

-

## Before / After

<!-- Optional. For user-visible changes: what the user saw before and what they see now, as a short description or screenshots. Write "N/A" when there is nothing to see. -->

| Before | After |
| ------ | ----- |
|        |       |

## Release Notes Candidate

<!-- Copy/paste friendly text for CHANGELOG. Keep tense and style consistent. -->
<!-- Keep this aligned with the entry under CHANGELOG.md > Unreleased. -->
<!-- docs/releases is consolidated separately when the release is cut. -->
<!-- Use "N/A" if this should not be included in release notes. -->

-

## Testing

- [ ] Unit tests added/updated
- [ ] Existing tests pass locally
- [ ] Manual smoke test completed
- [ ] Settings → About build hash matches the PR's latest commit and shows no `+dirty` (write "N/A, release build" when the test run used `npm run build` or `npm run build:validated`, which produce the production bundle without a hash)

### Test Evidence

<!-- Commands run and key results. Example:
- npm run test:unit
- npm run build:validated -->

-

## Risk and Rollback

Risk level:

- [ ] Low
- [ ] Medium
- [ ] High

Rollback plan:

-

## Checklist

- [ ] Base branch is dev
- [ ] Branch is scoped to one concern
- [ ] No unrelated files included
- [ ] If validation logic changed, tests updated
- [ ] Accessibility-related changes cite the applicable WCAG 2.2 success criterion (or state the project/platform expectation), or are marked N/A (see [ACCESSIBILITY.md](../ACCESSIBILITY.md))
- [ ] User-facing changes are recorded under `CHANGELOG.md` > `Unreleased`, or marked N/A

## Manual test checklist

Status:

- [ ] Completed
- [ ] Not completed (explain why and list remaining steps)
- [ ] Not applicable (explain why)

<!-- When completed, append the manual-test-checklist and its results below. When not completed, state the blocker and remaining steps; do not claim unchecked items passed. -->

-
