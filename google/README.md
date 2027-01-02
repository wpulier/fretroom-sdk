# Fretroom on Google

[Open the launcher in Google Cloud Shell](https://shell.cloud.google.com/cloudshell/editor?cloudshell_git_repo=https%3A%2F%2Fgithub.com%2Fwpulier%2Ffretroom-sdk&cloudshell_git_branch=main&cloudshell_tutorial=google%2Flaunch.md&show=terminal)

From a signed-in Cloud Shell in this checkout, run `bash google/launch.sh`. This builds the SDK and creates a dedicated Firebase project on Spark. It configures Google sign-in, Firestore in `us-central1`, private security rules and Firebase Hosting. It does not attach billing or use a separate backend. For quota and storage limits see [Firebase pricing](https://firebase.google.com/pricing). The optional `FRETROOM_SUPPORT_EMAIL` replaces the Firebase support alias on Google's consent screen.

The project's public address appears after deployment. On repeat deployments use the same checkout or set `FRETROOM_PROJECT` to the ID of the existing dedicated project created by the launcher. **Deploying replaces that project's Firestore rules and hosting release.** Keep the ignored project file private to your checkout. The Google build includes only public web app identifiers. Never supply an admin key or OAuth secret to the browser.

For a studio-only update from the original checkout, run `git pull --ff-only origin main && bash google/launch.sh --hosting-only`. This requires an existing project and web app. It leaves the sign-in configuration, private rules and Firestore data in place.

## Automated releases

The shared [developer guide](../AGENTS.md) covers the local and release checks. Pull requests run the checks with read-only GitHub access. A passing push to `wpulier/fretroom-sdk` on `main` can publish the studio and SDK downloads on Firebase Hosting. The separate GitHub Pages site is unchanged.

### One-time setup for the Fretroom owner

In the original Google Cloud Shell checkout, review [the setup script](enable-releases.py) and run

```sh
git pull --ff-only origin main && python3 google/enable-releases.py
```

The script targets only the existing Spark project `fretroom-b4428cdf`. It enables the IAM, IAM Credentials and Security Token Service APIs. It creates a dedicated identity pool, GitHub provider, keyless service account and custom role for Hosting updates and the project and service checks required by Firebase. It leaves billing, user accounts, the database and Firestore rules alone. It can be rerun after a partial setup. It stops on unexpected trust settings or privileges. Never upload keys or tokens to the repository.

Allow a few minutes for Google to apply permissions. In [Fretroom Actions](https://github.com/wpulier/fretroom-sdk/actions/workflows/fretroom.yml), choose **Run workflow** on **main** for the first release. Subsequent pushes run automatically. No setup is needed on an agent's machine. Only the publishing job requests a short-lived Google identity. Google verifies the numeric repository and owner IDs, repository name, workflow path, main ref and event. Treat write access to main as production access. Protect main and review edits to workflows, scripts and dependency locks.

### Verification and recovery

The job rebuilds the tested commit, checks the archive digests, skips superseded commits and publishes only Hosting. It verifies the live commit, studio, SDK, assistant guide and tools, account bundle, checksums and a denied signed-out read. After building locally, run `npm run verify:live` to check production without credentials. It compares the compiled files and prints the live commit when available. Test private writes in the emulators. A public check cannot confirm a real user's Google login.

If verification fails after a release, inspect the run and the deployed commit before retrying. Revert a broken change on main and let the new run publish the fix. To stop publishing immediately, disable the `github` provider in the `fretroom-releases` identity pool and cancel active publishing jobs. Already-issued credentials may remain valid until expiry.

## User experience

Firebase Hosting opens the studio at both `/` and `/playground.html`. The SDK overview is at `/overview.html`. New visitors can choose **Upload song** to open JSON or six-line TAB, **Copy for agent** to start a song, **Sign in → Continue with Google** to save across devices, or **Continue as guest** to practice in the browser. **Practice offline** offers the downloadable player and optional setup instructions for a computer agent. Returning members open their last version or an empty file. Piece, example and paste links keep their destination. Guests can choose **Sign in** beside **Docs**. Copying browser music into an account requires separate approval. The downloaded player runs its own server without sign-in.

Scores, up to 20 earlier revisions per set, favorites, folder links, camera and practice settings sync to the signed-in account. A single serialized set can be up to 960,000 bytes. Wait for **Synced** before leaving a device. Large arrangements can be split into sets. Playback and rendering stay on the device.

The hosted guide supports normal chat links. Link to `playground.html#my-music` for account access. Direct access needs both a WebMCP-capable browser and an assistant client that can use that tab’s tools. The studio supports the Document API and the earlier Navigator API. In these browsers, the only tool available before consent is `connect_fretroom`. It opens a prompt on request and returns a status without account details. The user can also use **Account → Connect assistant**. The `#connect` and `#reconnect` links lead to the same decision. Only explicit approval grants music tools, until disconnect, sign-out, reload or closing the tab. Unsupported browsers explain how to use music links. Grant this only to a trusted assistant. Google sign-in alone never gives another application access to your music. Regular chat links and the downloaded local connector still work separately. This Spark deployment has no remote HTTP MCP server.

## Testing

Use Node 24, Python 3 and a Chromium browser. In the repository root, run `npm ci --ignore-scripts`, `npm run build` and `npm --prefix google ci --ignore-scripts`. Set `CHROME` to the browser executable if needed.

- `npm --prefix google test` checks the storage adapter with a test double.
- `npm --prefix google run test:auth` uses Firebase Auth's local Google provider with simulated storage, browser agent and iframe relay.
- `TEST_WEBMCP=native npm --prefix google run test:auth` runs the same flow with Chromium’s WebMCP feature enabled. It registers, discovers and executes real browser tools, then checks both the original and variation in a second browser profile. The account and database remain test fixtures. This test requires Chromium with the Document API.
- `npm --prefix google run test:emulators` requires Java 25 and Google's Firestore emulator. It tests cross-account access, guest denial, revisions and the browser flow with Firestore.
- After deployment test the actual provider, two separate user accounts, simultaneous updates, reconnection, sign-out and a second device. Keep old links and the previous site's browser library accessible.
