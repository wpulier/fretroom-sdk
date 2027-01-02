# Developing Fretroom

This is the shared guide for Codex, Claude Code and other agents working on the SDK and studio. Start with `git status -sb` and the latest `origin/main`. Preserve unrelated edits and coordinate with changes that landed while you worked.

## How to work

- For requested product improvements, own the whole change. Reproduce the issue, implement it, add a regression test, run checks, fix failures and verify the result. Make ordinary reversible decisions independently. Leave questions and reviews read-only unless implementation was requested.
- For authorized routine releases, publish the tested change through the repository's normal main branch or pull request process. Respect branch protection. Follow the workflow to completion and check production yourself. Never force-push or overwrite concurrent work.
- Get the owner's decision for billing, irreversible data changes, expanded access or a major architecture change. Never ask for a password, login code, service account key or a user's library data. Use the emulators for writes. Keep developer deployment access separate from user sign-in and assistant consent.
- Report the commit, checks, live URL when verified, and anything still unverified. Distinguish emulator coverage from a real account test. If blocked, give the smallest remaining owner action.

## Product contract

- Music is the resource. The shared player owns timing, fingering, animation and sound. Keep `save_music` usable with just `music`. Keep links and the paste/file fallback working without installation.
- Start in **My Pieces** with simple AI guidance. Keep Examples easy to reach. A piece can stand alone. Variations belong under their original, and edits preserve history. Keep the playground's cameras, acoustic/electric selector and practice controls.
- Signed-out work stays local. Sign-in opens My Pieces and respects explicit music links. Require consent before importing local music or granting assistant tools. Preserve bookmarks, privacy, undo and practice state across reloads.
- For the core journey, check a fingerpicking exercise, simplify two bars, select fretting hand and intervals, loop at 60%, add a harder variation, undo and reopen. Keep audio going during background edits where the browser permits.
- For hand, fingering, rig or playback changes, follow [the visual review](authoring/realism-review.md#review-the-hands-during-each-iteration) during each iteration. Inspect both hands against the real performance, current main, original and best accepted build before retaining a change. Review the choices of fingers and barres as well as the moving and resting poses. Reject visible regressions even when contact and timing tests pass. Keep private takes and comparison media outside the repository.

## Commands

Use Node 24.22.3, Python 3, a recent Chrome or Chromium and Java 25 for Firestore. Set `CHROME` if the executable is outside PATH.

- From a clean checkout run `bash google/check.sh`. It installs both lockfiles and runs the release checks without production access. Use `bash google/check.sh --local` for a pass with simulated storage when Java or the Firestore download is unavailable.
- For iteration use `npm run build`, `npm run preview` and focused tests such as `npm run test:catalog`, `npm run test:studio`, `npm run test:control` and `npm --prefix google test`. Rebuild before browser tests. For rendering changes also test real WebGL and review the relevant checks in STUDIO-TESTING.md. The flat browser suite alone cannot verify 3D quality.
- Edit source in `src/`, `site/`, `starter/` and `google/`. Generated `sdk/`, `dist/` and `google/web/` are disposable. For changed downloads, version the SDK and starter consistently, inspect the archives, update `SHA256SUMS` from the reviewed build and rerun checks. Do not change checksums just to silence a failure.

## Shipping

Use [Fretroom Actions](https://github.com/wpulier/fretroom-sdk/actions/workflows/fretroom.yml) for the Google site. After the one-time [owner setup](google/README.md#automated-releases), passing changes on main publish Firebase Hosting. Check the exact run for your commit. From a fresh build run `npm run verify:live` and compare the reported release commit with main. The live studio is https://fretroom-b4428cdf.firebaseapp.com/playground.html.

The workflow leaves Firestore rules, Google sign-in settings, IAM, billing and the separate GitHub Pages deployment unchanged. Flag changes to these surfaces explicitly. Never run the initial project launcher to fix a routine release. To recover a bad release, revert the offending change on top of current main, retest and verify the new run.
