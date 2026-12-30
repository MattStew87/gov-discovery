# Automatic checks

## Inputs
Use an isolated database, synthetic statement and controlled clock.

## Process
Confirm no public fetch occurs before saving. Repeat a check during a pending request and restart before and after six hours. Simulate failure, missing summaries and changed deadlines. Confirm the default request contains no skills. Toggle a source and connect a synthetic SAM.gov key.

## Outputs
Source status and counts persist. Failed checks retain earlier records. A new agency link preserves saved decisions. An incomplete duplicate keeps known details unless a new fact requires review. Disabling SAM.gov clears the in-memory key.

## Check
Run `tests/discovery.test.mjs` and `npm run verify`. Check a changed requirement and a new profile both invalidate the previous answer.
