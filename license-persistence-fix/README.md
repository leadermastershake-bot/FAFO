# License persistence corrections

## Client-side corrections

Replace the corresponding frontend files with these versions and test the license flow.

Corrections include:

- One normalized per-user license key for saving and loading.
- Migration from legacy localStorage license keys.
- `activated: true` after successful license validation.
- Support for legacy licenses that have a code but no activation flag.
- Correct activity-key cleanup on logout.
- Browser storage failure notifications.
- IndexedDB write completion before promises resolve.
- Settings, issued-code, and audit-log backup, merge, and restore handling.
- Per-user SQL loading and saving with protection against cross-account races.

## Updated views

- `views/LicenseModal.jsx` and `views/LicenseView.jsx` activate licenses through the SQL API and store the sanitized license returned by the server.
- `views/Dashboard.jsx` uses expiration-aware license status.
- `views/AuthView.jsx` reflects MySQL-backed license syncing.

## MySQL and PHP setup

1. Run `sql/001_create_licenses_table.sql` in the target MySQL database.
2. Deploy `api/license.php` to a web-accessible PHP endpoint with PDO MySQL enabled.
3. Configure the PHP process using environment variables or a config file:
   - Required: `MYSQL_HOST`, `MYSQL_DATABASE`, `MYSQL_USERNAME`, `MYSQL_PASSWORD`, `LICENSE_SECRET`.
   - Optional: `MYSQL_PORT` (defaults to `3306`) and `APP_ORIGIN`.
   - To use a config file, copy `config/license-db-config.example.php` to `license-db-config.php` outside the public root and fill in the values. Set `LICENSE_CONFIG_FILE` to its path, or place it in the parent directory of the public root, which is the default lookup location.
4. `LICENSE_SECRET` must match the secret used to derive existing license codes. Rotate any exposed credentials and keep them out of the repository.
5. Set `globalThis.LICENSE_API_URL` or edit `API_URL` in `sqlLicenseStore.js` if the endpoint is not `/api/license.php`.
6. Add authentication and authorization to the API before production use.

Test by signing in, entering a valid license, refreshing the page, and confirming that the license remains active without re-entry and that the MySQL `licenses` row is updated.
