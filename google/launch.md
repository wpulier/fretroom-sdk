# Publish Fretroom on Google

## Launch your studio

Authorize Google Cloud Shell with the account that should own Fretroom. This creates one Firebase project on Spark with Google sign-in, a private Firestore library in the US and Firebase Hosting. The launcher leaves billing unlinked.

Run the following in the Cloud Shell terminal from the SDK folder.

```sh
bash google/launch.sh
```

If Firebase asks you to sign in, complete the prompt inside Cloud Shell. Keep any login code there. A new Google account may need to accept the [Firebase terms](https://console.firebase.google.com/) first.

## Verify your studio

Open the studio link printed at the end. Open a piece, select **Sign in → Continue with Google → Save to My Pieces** and reopen it on another device. Sign out on the first device to check that the local original is still there. Use the public homepage at the same address for **Copy new version for agent**.

For an interrupted deployment, rerun the same command in this checkout. Once the project exists, its ID is recorded in `google/.deploy-project.json`.
