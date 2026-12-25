# License persistence corrections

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

Test by signing in, entering a valid license, refreshing the page, and confirming that the license remains active without re-entry.

SQL persistence is not included because no SQL backend was provided.
