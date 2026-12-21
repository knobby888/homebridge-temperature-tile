# Security and privacy

Temperature Tile runs locally. Homebridge configuration, credentials, accessory caches, sensor histories, and backups must stay on the Homebridge machine and must never be committed to this repository or attached to public issues.

## Reporting a vulnerability

Use GitHub's private vulnerability reporting feature when available; otherwise contact the maintainer privately before posting details. Include only the minimum relevant, redacted information. Never post real API tokens, passwords, bridge pairing codes, device identifiers, or configuration backups.

## Development safeguards

This project uses a single official npm package, `homebridge-temperature-tile`. The main branch represents the stable release; beta development takes place on the test branch. Changes to runtime behavior must preserve existing settings and accessory identities.

Commit source code, documentation, and synthetic test fixtures only. The source-safety check rejects unexpected paths, credential-like literals, and Homebridge runtime files; review all new files before committing. Publishing credentials belong in GitHub Actions secrets, never in source or workflow logs. If a credential is accidentally committed, revoke or rotate it promptly; deleting the current file does not remove it from Git history.
