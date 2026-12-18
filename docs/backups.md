# Backups (PEER-53)

## What is backed up
Every night at 02:30 (Bhutan time) the **Backup** workflow (`.github/workflows/backup.yml`) copies:

- every Firestore document, with all subcollections;
- every sign-in account: uid, email, name, verified, disabled and role claims. **Password hashes are not copied.**
  After a restore, people choose a new password with "Forgot password".

Each copy is kept for **7 days** as a workflow artifact (Actions → Backup → a run → Artifacts).
You can also start one by hand: Actions → Backup → Run workflow.

## Who can open a backup
The repository is public, so each backup is encrypted before it is uploaded
(`backend/src/backup/crypt.js`: AES-256-GCM, its key locked with RSA-4096). The workflow only has
the **public** key (`backend/src/backup/backup-public-key.pem`). The **private** key was made on the
owner's computer and is not in the repo or GitHub. Without it no one, including GitHub, can read a
backup, and a backup can't be opened if the private key is lost. Keep it in two safe places
(for example a password manager and a USB stick).

To use a new key pair, replace `backup-public-key.pem`; older backups still need the old private key.

## Restore
1. Download the artifact and unzip it to get `peerlytics-YYYY-MM-DD.plbk`.
2. Check what is in it (decrypts only, touches no database):
   `cd backend && node src/backup/cli.js read <file.plbk> <private-key.pem> out.jsonl`
3. Dry run against the project in `FIREBASE_SERVICE_ACCOUNT`:
   `node src/backup/cli.js restore <file.plbk> <private-key.pem>`
4. Restore: add `--write`. Documents in the backup overwrite the live ones; documents that are not in
   the backup are left alone. Accounts that no longer exist are created again, with their roles.

`out.jsonl` holds names and emails in plain text: delete it when you are done.

## Also on
- **Delete protection** is on for the `(default)` database, so it can't be deleted by mistake.
- Firebase's own scheduled backups and point-in-time recovery need billing on the Google Cloud project.
  If billing is turned on later, `firebase firestore:backups:schedules:create --database "(default)"
  --recurrence DAILY --retention 7d` adds them alongside this workflow.

## Cost
A backup reads every document once. That counts toward Firestore's free 50,000 reads a day, so with
more than about 40,000 documents the backup alone would pass the free reads.
