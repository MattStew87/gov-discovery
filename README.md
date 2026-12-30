# Gov Discovery

Find federal research opportunities that a small team could deliver. Review the work, see which capabilities match, and look up companies that have won related awards.

## Start on your computer

1. Install [Node.js LTS with npm](https://nodejs.org/en/download). The minimum version is Node.js 22.16.
2. On GitHub, choose **Code → Download ZIP** and extract the entire folder. A Git clone works too.
3. **On Windows, double-click `Start-Gov-Discovery.cmd`** in the folder containing `package.json`. Your browser opens when the app is ready.

To use a terminal instead, open it in the extracted folder and run one command.

| Terminal | Command |
| --- | --- |
| Windows PowerShell | `npm.cmd start` |
| macOS or Linux | `npm start` |

Open [Gov Discovery](http://127.0.0.1:4317). Leave the terminal open while you work. Press **Ctrl+C** to stop. Use the same folder and command next time.

The first start downloads the packages pinned in `package-lock.json` and builds the interface. You'll need internet access for installation and public source checks. The app includes local SQLite storage. You can discover opportunities without an account or an API key.

## Find your first matches

1. **Upload your capability statement.** Choose or drop one unlocked PDF with selectable text, up to 10 MB and 20 pages. Run OCR on image-only scans first.
2. **Check the extracted name and skills.** Add missing capabilities. Enter your current team size and the most people you could staff on a project, including contractors. Both are 2–50. A team of two that can bring in eight more people enters **2** and **10**.
3. **Choose Find opportunities.** SBIR/STTR and Grants.gov start checking automatically. Open **Sources** to see progress, coverage limits and the last check. Results appear as each source responds.
4. **Review a listing.** Compare the work with your skills, staffing limits and the source excerpt. A fit answer applies only to that listing and can be changed or cleared. Use the official notice to verify dates, eligibility and requirements.

Open **How fit works** beside the filters for a quick guide. **Strong** means the listed skills match or you confirmed the work. **Potential** flags questions or a need for a partner. **Lower fit** includes weak overlap and explicit restrictions. **Unrated** means the scope or deadline is missing. These labels help you prioritize review.

A single solicitation can list many research topics. Listings without a description stay unrated. When the source provides several submission dates, the next due date appears separately from the final close.

**Save** keeps a listing on your shortlist. **Pass** moves it to **Passed**, where you can restore it. A revised listing can return for review. Search the workspace with **Ctrl+K** or **⌘K**.

**Companies** shows award recipients, relevant work and reported size when available. A related award is evidence of experience. Verify the contact and their interest in teaming. You can edit an introduction locally, copy it or open it in your email app. Gov Discovery never sends a message. Drafts stay in this tab under your company name until you reload.

## Optional setup

| To do this | Where to go |
| --- | --- |
| Change the PDF, staffing or STTR research partner | **Settings → Company**. Leave the partner question at Unsure if you haven't confirmed one. |
| Check another source or search by keyword | **Sources**. An explicit search sends your terms to the selected public service. SBIR searches topics and past awards. Grants.gov keyword searches include all applicant types. |
| Add federal contract notices | Enable **SAM.gov** in **Sources** and enter a [SAM.gov API key](https://open.gsa.gov/api/get-opportunities-public-api/#authentication-and-api-keys). The key stays in server memory until you disable SAM.gov or stop the app. |
| Track planned purchases | Enable **NASA** or **DOE** under **Sources → Forecasts**. Plans appear separately. Defense and Commerce are manual links. |
| Get a second opinion or refine a draft | Open **Settings → Codex**. If prompted, choose **Install Codex locally**, then **Sign in with ChatGPT**. Existing [Codex CLI](https://developers.openai.com/codex/cli/) sign-ins are recognized. |

Installing Codex is optional. When requested, the app downloads a pinned client for this folder only. Allow about 500 MB on Windows. The [Codex app server](https://developers.openai.com/codex/app-server/) handles sign-in.

Automatic matching runs locally. A Codex request sends your confirmed profile, including optional notes, and the relevant listing or award details. Revising an introduction also sends your draft and instruction. These actions can use your account allowance. Model preference applies to both actions across the workspace.

## Coverage and privacy

- Enabled public sources refresh every six hours while the app runs, with catch-up at launch and a 30-minute retry after a failure. **Refresh all** starts a check on demand. Disabling a source hides its records.
- Automatic [Grants.gov searches](https://grants.gov/api/common/search2) prioritize the latest postings tagged for small businesses or unrestricted applicants. Check the eligibility requirements in the notice.
- **Partial** means a search limit or an unavailable page restricted coverage. The SBIR.gov website fallback checks up to 60 topic pages and three award pages. Grants.gov and SAM.gov return up to 100 listings per query. Older records can remain visible. Boards can overlap.
- Use one company per installation on a trusted computer. The service listens on `127.0.0.1`. PDF extraction runs in memory. The confirmed profile, assessments, decisions and contacts are stored in `data/workspace/discovery.sqlite`. Automatic feed checks do not send your profile. Contact lookups request public SBIR pages.
- Stop the app before backing up `data/workspace/`. To move to a new download, copy that private folder into the new extraction before startup. For sharing, use a GitHub source archive or `git archive`. Keep `data/`, `.work/`, credentials, PDFs and reports private.

## If something goes wrong

- **No matches yet** — Check **Sources**, clear filters and inspect **Passed**. Try a keyword search for a capability. A forecast is a planning signal.
- **Windows can't find npm** — Install Node.js with npm, reopen the terminal and use `npm.cmd start` in the directory containing `package.json`.
- **Installation failed or packages changed** — Run `npm ci --include=dev --ignore-scripts`, then start again. This rebuilds the dependency folder. In PowerShell use `npm.cmd`.
- **Port in use** — If the app is already running, open [the local workspace](http://127.0.0.1:4317). To choose another port in PowerShell, run `$env:PORT = '4318'` before `npm.cmd start` and use the printed address.

## Development

Run `npm test` for the isolated checks and `npm run verify` for the browser journey. Install Chrome or set `BROWSER_CHANNEL=msedge` for Edge. See the [feature map](.agents/skills/verify/features/README.md) and [project guide](AGENTS.md). For a private SBIR report, follow the [screening workflow](workflows/screening/CONTEXT.md).
