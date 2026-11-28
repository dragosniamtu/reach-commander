# Mobile File List Implementation Plan

**Goal:** Show each mobile file/folder name above smaller metadata in both panes.

**Architecture:** Reflow the existing file table at 900px and below; use a mobile sorting control that emits the current sort event. Preserve desktop columns and shared state.

**Tech stack:** Angular, SCSS, existing Vitest and Playwright suites.

## Tasks

- [x] Update `file-table.component.html`, `.scss` and `.ts`: explicit table roles, mobile metadata labels, wrapping rows and a labeled native sort selector/direction button. Use existing sort values and `sortRequested`; do not change store behavior.
- [x] Remove theme-specific cell dividers from mobile rows in `src/styles.scss` while retaining each theme's selection and focus colors. Remove the outer shell's mobile minimum width and keep its pane area bounded for independent scrolling.
- [x] Update existing `tests/e2e/specs/file-row-layout.spec.ts` so its dense table check uses desktop width; verify mobile geometry, sorting, navigation and selection in the same suite, including screenshot artifacts. Run existing component/keyboard tests and production build.
- [x] Inspect the screenshots, run relevant existing interaction/theme browser coverage, review the diff and record results. Leave the feature ready for the user's release request.

## Verification

- Production Angular build passed.
- 35 component and keyboard tests passed (file table, commander panel and keyboard service).
- 32 browser tests passed: file row layout, commander navigation/selection, toolbar, Norton and Windows 95 themes, and subtitle generation including batch selection.
- Mobile layout checks cover 320px, 390px, 680px and 900px in all three themes; desktop checks cover 1440px. Pane bounds, internal overflow, wrapped names, smaller metadata, sorting, selection persistence across resizing, and folder/parent navigation are verified.
- Screenshot review caught the pre-existing 680px shell minimum width, which table-only overflow checks missed. A pane-bounds regression check reproduced the clipping before the shell fix, then passed afterward. The bounded mobile shell also prevents long directory listings from expanding both panes.
- Reviewed the final 390px pane screenshots in all themes. `git diff --check` passed.
- Release preparation: full frontend suite passed (608 tests); release-tag and documentation contracts passed (22 tests). Prepared v1.7.1 notes and updated the pinned installer version after the user requested publication.

## Publication follow-up

The v1.7.1 tag's Windows validation exposed two existing fixture races before publication: a one-second source-management deadline with a thread-blocking gate, and subtitle result files made visible before their writer closed. The follow-up uses an explicitly released asynchronous gate with a five-second deadline and atomically publishes fixture results, matching the worker. It changes test code only, retaining all assertions. The v1.7.1 tag remains intact; v1.7.2 is prepared for publication.

Validation after fixture fixes: 961 unit and 165 integration tests passed on Windows, all 19 related tests passed, and the three formerly flaky cases passed in ten consecutive runs. All 22 release/documentation checks passed.
