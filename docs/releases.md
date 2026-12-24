# Signed updates

The app installs an update by itself. It finds the checksums of the files in the same release on
GitHub, so without more, whoever can change a release could give everybody another program. That is
why the list `SHA256SUMS` can be signed with an Ed25519 key. The app has the public key and installs
nothing that is not in a list with a good signature, for exactly that version.

As long as `app/src/shared/updateKeys.json` is empty, releases are not signed and the app checks only
the checksums.

## Turn it on, once

1. On GitHub, make the environment `release` (Settings, Environments). Allow only the branch `main`.
2. Run `node scripts/sign-release.mjs key ../atrium-update-key.txt` on a computer you trust. It writes
   the secret key to that file, outside the repository, and the public key to `updateKeys.json`.
3. Keep the secret key in your vault, and put it in the secret `UPDATE_SIGNING_KEY` of the environment
   `release`. Then delete the file. Never put it in the repository, an issue or a chat.
4. Commit `updateKeys.json`. The next release has the key and is signed. From then on a release without
   a signature fails in `publish.yml`.

Copies of Atrium from before that release still take updates the old way, until they have it.

## Another key

Losing the key means that no copy with it can update by itself any more: people then have to
download a new version by hand. So keep it in a second safe place too.

To replace it, make a new one with the same command. The app then has both. Sign with the old key
until most people have a version with both, then change the secret, and take the old public key out
later. A key that leaked has to go at once: then people who have only that key update by hand.

## What it does not do

It protects against somebody who can change a release or its files. Somebody who can change the
workflows on `main`, or read the environment, can still have something signed. Protect that branch and
the accounts that can write to it. The first download from the website is checked by hand with
`gh attestation verify`.
