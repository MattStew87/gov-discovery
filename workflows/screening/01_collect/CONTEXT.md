# Collect public SBIR listings
## Inputs
Public listings via [source adapters](../../../sources.mjs) or an existing run's `01_collect/source.json`.
## Process
Fetch bounded pages. Save source data before inference. Optional awards.json supplements award history. An optional categories.json lists verified group URLs without descriptions.
## Outputs
Source snapshot, notices, optional supplements, check.md.
## Check
Require retrieval time, valid text, HTTPS evidence links, unique topic IDs and URLs and a nonempty batch. Report missing descriptions and collection limits. A pass confirms integrity within the batch, never exhaustive coverage.
