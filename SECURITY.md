# Security

Please use [Report a vulnerability](https://github.com/wpulier/fretroom-sdk/security/advisories/new) for security issues. Include the affected version and environment. Remove credentials, personal details and unrelated project files before sharing a report.

## Using the SDK

- Use the versioned archive from [Guitar Lab](https://wpulier.github.io/fretroom-sdk/) and compare its SHA-256 against the [published checksums](SHA256SUMS) for the matching release before extracting. A checksum detects a changed file when you trust the reference value. It is not a signature.
- Serve a dedicated folder containing your app and the SDK. Bind local development servers to the loopback interface.
- Keep secrets out of browser code, lesson documents, copied prompts and static assets. Browser-delivered files are visible to their recipients.
- Keep asset URLs under your control. Validate imported lessons as data. Never evaluate user-supplied JavaScript. Ask for permission before connecting a MIDI device.
- The published runtime package has no npm dependency install step, install scripts, executable commands or backend. Its bundled code runs in the browser.

## Local lesson controls

The lesson server listens on loopback. Each launch generates a token in `lessons/.controller` for the local CLI and stdio MCP adapter. Keep that file private. Share the JSON lesson documents individually. A connected assistant can read and edit lessons, control playback and request rendered frames and audio. Only give trusted applications access to the folder. Closing the local tab disconnects live controls. Stopping the server ends the session.

## Maintaining a release

Use a clean checkout with Node 24 and Python 3.9 or newer. Run `npm ci --ignore-scripts`, `npm run build`, `npm test` and `npm run test:starter`. For the site, serve the build using `npm run preview` and run `npm run test:browser` in another terminal. The two browser checks use Chrome and mute output.

The build checks the package manifest, allowed file list, embedded model resources, archive paths and contents. For a new release, review the generated files and update the tracked SHA256SUMS from dist/downloads before running the final tests. Never replace a previously published version with different bytes. The lesson space contains the Playground, so a change of that page needs a new version too. Review dependency alerts and scan the Git history and final archives for secrets before publishing.
