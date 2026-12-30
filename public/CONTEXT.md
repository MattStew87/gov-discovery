# Present the evidence

Read the [data flow](../workflows/02_discovery/CONTEXT.md) before changing a view.

- `app.js` owns navigation, active filters, selection, polling and unsent drafts. Refreshes should keep a reader's place, including a selection in the search field. Only follow the first result while the user hasn't interacted.
- `profile.js` handles PDF upload and confirmation. Show only the file prompt at first. Reuse the confirmation form in Settings.
- `settings.js` separates Company, Sources and Codex. Let discovery work without credentials. Trigger any optional installation, sign-in, public search or SAM.gov connection through its own control.
- `review.js` presents the requirements, source evidence and missing capabilities. Keep fit, timing and the team's Save or Pass decision separate. Forecasts and closed notices have their own views.
- `editor.js` keeps the original draft available during refinement. Review a suggestion before applying it. Opening an email client requires an address.
- `view.js` escapes source text, formats metadata and sends requests to the local API.

Use Tailwind and shadcn/ui, local Inter and JetBrains Mono, zinc surfaces, solid borders, compact controls and 12–16px gaps. Check long titles, empty lists, 320px phones, laptops and desktops with [browser verification](../scripts/CONTEXT.md).
