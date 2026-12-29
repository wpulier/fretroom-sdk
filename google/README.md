# Fretroom on Google

[Open the launcher in Google Cloud Shell](https://shell.cloud.google.com/cloudshell/editor?cloudshell_git_repo=https%3A%2F%2Fgithub.com%2Fwpulier%2Ffretroom-sdk&cloudshell_git_branch=main&cloudshell_tutorial=google%2Flaunch.md&show=terminal)

From a signed-in Cloud Shell in this checkout, run `bash google/launch.sh`. This builds the SDK and creates a dedicated Firebase project on Spark. It configures Google sign-in, Firestore in `us-central1`, private security rules and Firebase Hosting. It does not attach billing or use a separate backend. For quota and storage limits see [Firebase pricing](https://firebase.google.com/pricing). The optional `FRETROOM_SUPPORT_EMAIL` replaces the Firebase support alias on Google's consent screen.

The project's public address appears after deployment. On repeat deployments use the same checkout or set `FRETROOM_PROJECT` to the ID of the existing dedicated project created by the launcher. **Deploying replaces that project's Firestore rules and hosting release.** Keep the ignored project file private to your checkout. The Google build includes only public web app identifiers. Never supply an admin key or OAuth secret to the browser.

## User experience

The studio opens signed out. **Sign in → Continue with Google** enables an account library. A local piece stays private unless the user explicitly chooses **Copy and continue** or **Import local music**. Signing out restores this browser's local library. Browser libraries are per site. To move music from GitHub Pages, download a backup there and choose **Open music** on the Google site.

Scores, up to 20 earlier revisions per set, favorites, collections, camera and practice settings sync to the signed-in account. A single serialized set can be up to 960,000 bytes. Wait for **Synced** before leaving a device. Large arrangements can be split into sets. Playback and rendering stay on the device.

The hosted guide supports normal chat links. If a browser exposes WebMCP, **Account → Allow browser assistant** grants tools in this tab until disconnected or reloaded. Grant this only to a trusted assistant. Google sign-in alone never gives another application access to your music. Regular chat links and the downloaded local connector still work separately. This Spark deployment has no remote HTTP MCP server.

## Testing

Use Node 24, Python 3 and a Chromium browser. In the repository root, run `npm ci --ignore-scripts`, `npm run build` and `npm --prefix google ci --ignore-scripts`. Set `CHROME` to the browser executable if needed.

- `npm --prefix google test` checks the storage adapter with a test double.
- `npm --prefix google run test:auth` uses Firebase Auth's local Google provider with simulated storage, browser agent and iframe relay.
- `npm --prefix google run test:emulators` requires Java 21 and Google's Firestore emulator. It tests cross-account access, guest denial, revisions and the browser flow with Firestore.
- After deployment test the actual provider, two separate user accounts, simultaneous updates, reconnection, sign-out and a second device. Keep old links and the previous site's browser library accessible.
