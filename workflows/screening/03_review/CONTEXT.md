# Review screening results
## Inputs
The checked SQLite workspace and its run.json manifest.
## Process
Write the [summary template](../../../_templates/summary.md) with report counts. Inspect the scope, profile evidence and related awards.
## Outputs
`03_review/results.json`, summary.md and check.md. Subsequent decisions live in SQLite. Replaying the input refreshes the report and preserves choices for unchanged revisions.
## Check
Validate the exported count and confirm a replay preserves decisions with tests/review.test.mjs.
