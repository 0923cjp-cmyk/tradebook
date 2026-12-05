# Rithmic integration — prototype, not production enabled

This branch adds a read-only execution ingestion prototype and a live Firestore execution viewer. It does NOT yet convert fills to closed journal trades or provide self-service Rithmic login. Do not merge/deploy to customers until the gates below are satisfied.

## Provider requirements
Apply for Rithmic developer access and production approval for the TradeBook application. Confirm the FCM/prop firm's authorization, permitted history retention, concurrent session policies, and the correct system/URL. See https://www.rithmic.com/ and https://github.com/rundef/async_rithmic (unofficial SDK, independently review its license, version and conformance). Verify the exact login plant enum, response fields, transaction type, timestamp semantics and account filters against the approved SDK version. The prototype is not live-tested. No credentials belong in GitHub, Firestore client documents, browser storage or chat.

## Deployment (operator-only pilot)
Use a private scheduled worker with Firebase Admin application default credentials and a secret manager. Configure TRADEBOOK_UID (operator-verified Firebase UID), FIREBASE_PROJECT_ID, RITHMIC_USER, RITHMIC_PASSWORD, RITHMIC_SYSTEM, RITHMIC_URL, RITHMIC_APP_NAME, RITHMIC_ACCOUNTS (comma-separated explicit account allowlist), SYNC_LOOKBACK_HOURS (default 24). Install a reviewed and pinned async-rithmic version and firebase-admin; verify against the official test environment first. Run python integrations/rithmic/sync.py with SYNC_WRITE_ENABLED unset for a dry run; only enable after validating all mappings. Use a single worker per authorized account mapping, monitor failures, rate limits and missed windows; do not schedule overlapping runs. History availability depends on provider permissions. Use dedicated least-privilege service account; Admin SDK bypasses security rules.

## Firestore isolation
Raw executions: users/{uid}/rithmicFills/{hashed fill identity}; status: users/{uid}/rithmicSync/status. Do not modify existing users/{uid}/data/trades. Integrate these match statements into the EXISTING Firestore rules, not a wholesale replacement:
```
match /users/{uid}/rithmicFills/{id} {
  allow read: if request.auth != null && request.auth.uid == uid;
  allow write: if false;
}
match /users/{uid}/rithmicSync/{id} {
  allow read: if request.auth != null && request.auth.uid == uid;
  allow write: if false;
}
```
Audit overlapping broad recursive rules (Firestore allows access if any matching allow evaluates true). Verify cross-UID denial and client-write denial in emulator. In the UI, Dashboard > settings > Rithmic opens the read-only latest 100 fills panel.

## Release gates
- Confirm actual SDK schema and read-only access; no order routing.
- Verify fill identity stability, cancellations/corrections, timestamps, and history completeness; reconcile to broker statements.
- Implement persistent per-account cursor, retries, health monitoring, controlled backfill and correction handling.
- Implement account + exchange + contract position matching, partial exits, reversal, opening inventory, contract multipliers, fees and realized P&L; test against broker statements before feeding journal metrics.
- Implement authenticated multi-tenant connection provisioning, secret manager isolation, authorization and disconnect/revocation, customer consent, audit and deletion. Never expose broker credentials to other users. This pilot only supports an operator configured UID and account allowlist.
- Test existing Google login, manual log, mobile layout and deploy security rules before release.

Production remains disabled; no credentials or real trade data are present in this branch.
