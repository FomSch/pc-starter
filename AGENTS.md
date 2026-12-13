# Project workflow

- Treat the Raspberry Pi deployment as the known-working reference when beginning a refactor. Verify its current checkout and running process before assuming a local or remote branch matches it; a process may have started before the latest checkout.
- Develop changes on a separate branch, preserve existing uncommitted work, and test changes before proposing their integration into the default branch. The repository's default branch was `master` when last checked; verify it rather than assuming it is named `main`.
- The Pi may have local commits that are not on the remote. Compare commit IDs against the current remote, not just the locally cached remote-tracking branch. For example, the original refactor baseline was Pi commit `3724c88`, one commit beyond remote `refactor-env-token` at the time.
- Do not deploy, restart the Pi service, or push to the default branch as part of routine development without the user's direction. Keep local Pi configuration and credentials out of commits.
