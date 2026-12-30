# From source to review

Read [the vocabulary](../../GLOSSARY.md) first. A public listing, a solution approach and a company decision have separate identities.

```mermaid
flowchart LR
  PDF[Statement] --> P[Confirmed profile]
  P --> C[Capabilities]
  Source[Public listing] --> O[Opportunity]
  O --> R[Revision]
  R --> S[Solicitation link and dates]
  R --> A[Alternative approaches]
  A --> N[Requirements and evidence]
  N --> Q[Qualification]
  C --> Q
  P --> Q
  R --> D[Save or pass]
  P --> D
  Firm[Recipient] --> W[Historical award]
  W --> C
  W --> L[Related work]
  N --> L
```

- `sources.mjs` reads official APIs and public listings. `records.mjs` validates normalized records before a SQLite transaction. The same source ID updates a single opportunity. Different sources can describe the same work. Default Grants.gov checks request the most recent small-business and unrestricted results. Keywords search all applicant types.
- `ontology.sql` defines objects and relationships. `store.mjs` writes revisions and decisions. The latest choice follows its revision. A changed scope or closing deadline reopens review. A related agency link, parent solicitation, topic code and submission schedule live in `solicitation_reference` so richer source links can arrive without clearing decisions. Assessments depend on profile version, revision, date and rule version.
- `domain.mjs` uses a shared vocabulary to compare requirements, confirmed skills and historical work. Award similarities are computed on read and never add skills to a profile. A machine-inferred need is a lead to verify.
- `server.mjs` handles actions. `codex.mjs` can add an optional second opinion. A cited requirement can raise a question. Only user confirmation can resolve it. A changed profile, question or revision requires a fresh answer.
- `discovery.mjs` tracks each source independently. An enabled source is checked on confirmation, on schedule and on demand. Failed checks retain prior records. A partial duplicate with no new facts can preserve a previous description. Changed deadlines and revisions require a fresh assessment even if the description could not be retrieved. Automatic searches never send profile terms.
- `public/review.js` maps assessments to Strong, Potential, Lower fit and Unrated. Forecasts and closed listings have separate views. Saved and Passed are decisions, independent of qualification. A passed listing can be restored.
- `contact.mjs` reads public award or portfolio pages on request. Keep the citation with the result. Opening a draft never sends it.

Verify repeated imports, partial feeds, empty startup, a revised requirement and the return path from an award to a saved opportunity.
