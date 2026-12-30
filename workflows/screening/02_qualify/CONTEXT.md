# Assess possible approaches
## Inputs
The checked collection and the latest confirmed profile from data/workspace.
## Process
Apply [qualification rules](../../01_qualification/CONTEXT.md). [Domain logic](../../../domain.mjs) evaluates alternate deliverables and identifies uncertainty. Rank explicitly matched routes ahead of incidental mentions within a verdict. Never change eligibility based on award history.
## Outputs
`02_qualify/run.json`, discovery.sqlite and check.md. The snapshot is isolated from the live workspace.
## Check
Compare input IDs with every output, require a reason per verdict and stop on unexpected rows or status values.
