# Project guide

Start with [the glossary](GLOSSARY.md) for business terms. Record consequential trade-offs in [design decisions](docs/adr/).

- For qualification changes, read [the workflow](workflows/01_qualification/CONTEXT.md).
- For behavior checks, use [verify](.agents/skills/verify/SKILL.md) and its [feature map](.agents/skills/verify/features/README.md).
- Keep private inputs, contact details, generated outputs, databases and tokens out of Git. Review every staged patch before publishing.
- The root ignore list is restrictive. When adding a new source folder, explicitly allow its intended public files and check Git status.
- Do not send outreach or deploy without explicit authorization.
