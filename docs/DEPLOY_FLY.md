# Deploying on Fly.io

This guide puts the standalone app on Fly.io with one small machine and a 1 GB volume. With the `sin` region and a 512 MB machine, it is sized to fit Fly's Free plan monthly allowance ($5 of usage, which needs a card on file; usage above it is billed). Check https://fly.io/pricing on the day, because prices change.

Do the first deployment with **synthetic test data only**, and follow [STAGING_ACCEPTANCE.md](STAGING_ACCEPTANCE.md) before importing resident records.

## What the configuration does

| Setting in `fly.toml` | Why |
| --- | --- |
| One machine, `auto_stop_machines = "off"` | SQLite lives on a single volume. A second machine would get its own empty database. Always deploy with `--ha=false`. |
| 512 MB memory | Measured peak was about 290 MB with several people signing in and loading the map at once, so 256 MB is too small. |
| `CLIENT_IP_HEADER = "fly-client-ip"` | Fly's proxy sets this header and the app port is not reachable directly. Login limits then apply per visitor, not to everyone at once. |
| `BACKUP_DIR` + `BACKUP_KEY` secret | The app makes an encrypted backup 5 minutes after it starts and every 24 hours after that, keeping 30 days. These copies sit on the same volume, so they protect against mistakes, not against losing the volume. |
| `snapshot_retention = 14` | Fly also snapshots the volume daily. A snapshot is not a substitute for the encrypted backups (see README). |
| `/health` check | Fly restarts the machine if the app stops answering. |

## First deployment

1. Install `flyctl` (https://fly.io/docs/flyctl/install/) and sign in with `fly auth login`.
2. Choose a unique app name. In `fly.toml`, change `app = "mcity-parking"` and `APP_ORIGIN = "https://mcity-parking.fly.dev"` to that name. They must match exactly, with no trailing slash. Passkeys are tied to this address, so pick the final name now. Changing it later means everyone re-enrols.
3. Create the app without deploying it:

       fly apps create YOUR-APP-NAME

4. Generate the backup key on your own computer and store a copy in a password manager **before** setting it. Without this key the backups cannot be restored.

       openssl rand -hex 32
       fly secrets set BACKUP_KEY=PASTE_THE_64_CHARACTERS

5. Deploy. The volume is created automatically on the first deploy.

       fly deploy --ha=false

6. Open `https://YOUR-APP-NAME.fly.dev/health`. It should show `{"status":"ok"}`.

## Create the first administrator

Browser setup is switched off in production. Use the Fly shell, and run app commands as the `node` user so the database files keep the right owner:

    fly ssh console
    su node -s /bin/sh
    cd /app
    node scripts/user.mjs add you@example.com admin

The command then waits for the password on standard input. Type `{"password":"at least 12 characters"}`, press Enter, then Ctrl-D. Do not put passwords in command arguments, chat or GitHub.

Then approve the administrator's passkey:

1. On your own device, open `https://YOUR-APP-NAME.fly.dev/login`, sign in, and create the passkey when prompted. Keep the request ID on screen.
2. Within 10 minutes, in the Fly shell (still as `node` in `/app`):

       node scripts/approve-passkey.mjs you@example.com REQUEST_ID

3. Sign in again with the passkey.

Add a second administrator the same way, so one lost phone cannot lock everyone out. Staff are added with role `staff` and need the same passkey approval. Viewers use a password only.

## Check it is ready

In the Fly shell, as `node` in `/app`:

    node scripts/preflight.mjs

It checks the settings, database integrity, administrators, passkeys and recent backups, and says what to fix. It changes nothing. Resolve every FAIL before giving staff the address.

## Keep an off-host copy of the backups

The scheduled backups stay on the Fly volume. At least weekly, copy the newest one somewhere you control:

    fly ssh sftp get /app/storage/backups/NEWEST-FILE.enc ./NEWEST-FILE.enc

Keep these files away from the key. Test a restore into a separate folder following [ENCRYPTED_RECOVERY.md](ENCRYPTED_RECOVERY.md) and record how long it took. A backup that has never been restored doesn't count yet.

## Updating

After a reviewed change is merged into `main`:

    git pull
    fly deploy --ha=false

The site is briefly unavailable (a few seconds) while the machine restarts. The app finishes in-flight requests and closes the database cleanly on shutdown.

## Useful commands

    fly status                 # is the machine running?
    fly logs                   # app logs, including backup_completed / backup_failed events
    fly volumes list           # volume and its size
    fly volumes snapshots list VOLUME_ID

Watch the logs for `backup_failed` and `database_disk_low`. Fly does not alert on these by itself, so either check weekly or connect log alerts before going live.
