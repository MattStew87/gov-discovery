# Screen a batch of public listings
Use [collection](01_collect/CONTEXT.md), [qualification](02_qualify/CONTEXT.md), then [review](03_review/CONTEXT.md).
The numeric run directory under `data/runs/` holds all products. Each stage writes a readable output and a check.md verdict. A failure stops the run. Recheck all three verdicts before using the report.

Run npm run collect after confirming the profile. The live app uses the [discovery workflow](../02_discovery/CONTEXT.md). Reports run in their own SQLite database.
