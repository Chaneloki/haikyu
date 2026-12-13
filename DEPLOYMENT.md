# Render deployment

This repository includes a Render Blueprint for a single Node.js web service.
It builds the Vite frontend and serves it from the Express app, including the
API. It is not a GitHub Pages static-site deployment.

## Deploy

1. Push this repository to GitHub.
2. In Render, choose **New → Blueprint**, connect `Chaneloki/haikyu`, and select
   the branch to deploy.
3. Before creating the service, provide a unique `APP_PASSWORD` of at least
   16 characters when Render prompts for the required secret.
4. Create the Blueprint and wait for the build and `/healthz` health check.
5. Open the Render service URL and sign in with the configured password.

The service listens on Render's assigned port and accepts Render's public
hostname. To use a custom domain, set `APP_HOST` to that hostname in the
service's environment settings.

## Free-plan storage limits

The Blueprint uses Render's free web-service plan and stores application data
under `/tmp/across-worlds`. Free instances have ephemeral storage and may spin
down; chat history, settings, credentials saved in the app, and uploaded files
can be lost after a restart, redeploy, or instance replacement. This setup is
for trying the app, not for keeping personal data. Do not enter sensitive
information or paid-provider credentials unless you accept that risk.

To keep application data across deploys, use a paid Render instance with a
persistent disk and change `DATA_DIR` to the disk's mount path.

The hosted Linux service does not provide macOS `say` or the local Whisper and
ffmpeg tools described in the README, so those local voice features are not
available unless you separately configure compatible server-side tools.

## Local checks

```sh
npm ci
npm run build
npm test
```
