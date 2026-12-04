# Staging configuration from Windows (SP-MVP-EXT-001)

Status: **instructions only. Run this on staging only after it is approved, and only once.**

`scripts/db/staging-config.sql` loads and activates taxonomy tx-0.2 as the founder, sets one cent token caps for the free stand-in classifier, and proves all twelve SP-MVP-EXT switches are still off. It turns no switch on and spends nothing. Everything happens in one transaction: if any step fails, nothing is changed.

The earlier version read the taxonomy payload through a shell backtick, which does not work on Windows (psql runs backticks with `cmd.exe` there). Now a small Node script writes the payload to a file next to the SQL script, and psql includes that file. The same steps work on Windows, macOS and Linux.

## What it refuses (and changes nothing)

* the member Production database (`env_identity.marker` exists);
* a database where migration `20270115000000` is not recorded (not the released staging database);
* a database without exactly one founder account;
* a database where tx-0.2 is already loaded (so running it twice is safe: the second run refuses);
* a database where any of the twelve SP-MVP-EXT switches is already on;
* a missing payload file, or a payload whose length or md5 is not the one written in its own file (for example, a payload cut short), or a payload that is not release tx-0.2.

`scripts/db/staging-config-test.sh` runs the script on a throwaway database shaped like staging and checks each of these, plus the full load, on every CI run.

## Rules

* **Never put a password in a command, a connection string, a file or an environment variable** (no `PGPASSWORD`). `psql` asks for it.
* **Never weaken TLS.** Use `sslmode=verify-full` only. If the connection fails a certificate check, stop and report it.
* Never paste a password or connection string into a chat, an issue or a commit. Share only the output lines below, with any host name removed.

## One time setup

You need `psql` (version 16 or later) and Node 22. If `psql` is not set up yet, follow "One-time setup" steps 1, 2 and 5 in `docs/STAGING-CHECKS-WINDOWS.md`. Check both:

```powershell
psql --version
node --version
```

## Steps

1. **Open PowerShell in your repository folder and update it to the staging tip.** The working tree must be clean.

   ```powershell
   git fetch origin
   git checkout staging
   git pull --ff-only
   git status --short
   ```

   `git status --short` should print nothing.

2. **Set the connection for this PowerShell window only.** Replace `<pooler host>` and `<staging project ref>` with the staging values from the Supabase dashboard (Connect, session pooler). There is no password in it; psql asks for the password when it connects. The root certificate is Supabase's public root CA, committed in the repository.

   ```powershell
   $env:Path += ";C:\Program Files\PostgreSQL\17\bin"
   $env:PGSSLMODE = "verify-full"
   $env:PGSSLROOTCERT = "$PWD\config\certs\supabase-root-2021-ca.crt"
   $env:STAGING_DB_URL = "host=<pooler host> port=5432 dbname=postgres user=postgres.<staging project ref> sslmode=verify-full"
   ```

   The certificate path goes in `PGSSLROOTCERT`, not in the connection string: inside a connection string psql reads a backslash as an escape, so `sslrootcert=C:\path\file.crt` would point at `C:pathfile.crt` and the connection would fail. Check the file is there:

   ```powershell
   Test-Path $env:PGSSLROOTCERT
   ```

   It must print `True`.

3. **Write the payload file.** It goes to `scripts\db\staging-config-payload.sql`, next to the SQL script. It is generated, so it is never committed (`.gitignore`).

   ```powershell
   node scripts\taxonomy\write-payload-sql.mjs
   ```

   It prints a warning that 99 mappings pending human review are withheld (expected), then four lines like these:

   ```
   wrote C:\...\scripts\db\staging-config-payload.sql
   file sha256:     <64 hex characters>
   payload release: tx-0.2
   payload bytes:   312709
   payload md5:     797ea09958b46cb6edc9c4f18601ebbf
   ```

   The bytes and md5 above are those of the tx-0.2 seeds on staging when this was written; if the seeds have changed since, the numbers change too. Write the bytes and md5 down. Check the file is the one the script described:

   ```powershell
   Get-FileHash scripts\db\staging-config-payload.sql -Algorithm SHA256
   ```

   The hash must equal the `file sha256` line (PowerShell shows it in capitals; that is fine).

4. **Run the configuration.** psql asks for the staging database password from your password manager.

   ```powershell
   psql $env:STAGING_DB_URL -X -f scripts\db\staging-config.sql
   ```

   On connecting, psql uses TLS with full verification (it would refuse otherwise). Then check the output:

   * `payload_bytes` and `payload_md5` are the numbers from step 3. The script also checks this itself and refuses, changing nothing, if they differ;
   * after `--- result ---`: a `tx-0.2` row with status `active`; `intel.settings` shows provider `stub`, shadow mode on, both caps `0.01` and both prices `0`; all twelve switches show `f` (off).

   If the output ends in an `ERROR` line, nothing was changed. Copy that line (without any host name) and report it.

5. **Remove the payload file.**

   ```powershell
   Remove-Item scripts\db\staging-config-payload.sql
   ```

## Running it again

Once tx-0.2 is loaded, running the script again refuses with `refused, nothing changed: tx-0.2 is already loaded here`. That is the expected answer, not a fault.
