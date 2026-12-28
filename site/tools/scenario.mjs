/**
 * End-to-end demo scenario: bootstraps the whole DevToolbox demo (users, bots,
 * teams, project, backlog, sprints, assignments) AND captures every site asset,
 * as an ordered, resumable, step-by-step process.
 *
 *   node tools/scenario.mjs            # interactive TUI (recommended)
 *   node tools/scenario.mjs --list     # print the step list
 *   node tools/scenario.mjs <id>       # run one step by id (e.g. admin-users)
 *
 * Step types:
 *   generate    mutates data (idempotent — skips what already exists)
 *   screenshot  captures a .png; confirm [Enter=ok / r=retry / s=skip]
 *   video       captures a .webm (login/setup trimmed); same confirm
 *   manual      you act in YOUR browser (changes persist → the script sees them),
 *               then confirm in the TUI
 *
 * Two-browser model: this runs its own Playwright session (logged in as the
 * admin). Manual steps are done by YOU in your own Chrome; because they persist
 * to the DB, the Playwright session picks them up on the next step.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import * as L from "./capture-lib.mjs";

const PWD = process.env.SCENARIO_PASSWORD || "kreslo";
const ADMIN = { name: "John Snow", email: "john.snow@test.sk", password: PWD };
const PEOPLE = [
    {
        name: "Robert Baratheon",
        email: "robert.baratheon@test.sk",
        password: PWD,
        admin: true,
        color: "#fda4af",
    }, // rose (pastel)
    {
        name: "Robert Stark",
        email: "robert.stark@test.sk",
        password: PWD,
        admin: true,
        color: "#7dd3fc",
    }, // sky (pastel)
];
const BOTS = [
    {
        name: "Qwen",
        gateway: "http://gateway-goose-qwen-local:9090",
        color: "#d8b4fe",
    }, // purple (pastel)
    {
        name: "Glm",
        gateway: "http://gateway-goose-glm-cloud:9090",
        color: "#fcd34d",
    }, // amber (pastel)
];
const PROJECT_NAME = process.env.SCENARIO_PROJECT_NAME || "DevToolbox";
// The agent the agent-run clips assign; its gateway must be running.
const RUN_AGENT = process.env.CAPTURE_RUN_AGENT || "Kimi";

// shared mutable state threaded across steps
const state = {
    projectId: null,
    bots: {},
    runIssue: process.env.CAPTURE_RUN_ISSUE || null,
    shotIssue: process.env.CAPTURE_SHOT_ISSUE || null,
    runVideoIssue: process.env.CAPTURE_RUN_VIDEO_ISSUE || null,
};

// ─────────────────────────── generate helpers (idempotent) ───────────────────────────

async function userRow(page, name) {
    return page.locator("tr", { hasText: name }).first();
}
async function userExists(page, name) {
    await L.gotoApp(page, `${L.BASE}/admin/users`);
    await L.settle(page);
    return (await page.locator("tr", { hasText: name }).count()) > 0;
}

async function openCreateUser(page) {
    await L.gotoApp(page, `${L.BASE}/admin/users`);
    await L.settle(page);
    await page.getByRole("button", { name: "Create user" }).first().click();
    await page
        .locator(".ui-dialog")
        .first()
        .waitFor({ state: "visible", timeout: 8000 });
}

// set the create-user avatar colour (#cu-color) so each user gets a distinctive
// colour instead of the app's random default — same input-event dance as #td-color
async function setUserColor(page, hex) {
    if (!hex) return;
    const c = page.locator("#cu-color");
    if (!(await c.count())) return;
    await c.evaluate((el, v) => {
        el.value = v;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
    }, hex);
    await page.waitForTimeout(150);
}

// create a human user (idempotent). If shotFile is set, screenshot the filled form first.
async function ensureUser(page, u, shotFile) {
    if (await userExists(page, u.name)) {
        if (shotFile) {
            // still capture the form (fill, shoot, cancel — no dup)
            await openCreateUser(page);
            await page.fill("#cu-name", u.name);
            await page.fill("#cu-email", u.email);
            await page.fill("#cu-password", u.password);
            await setUserColor(page, u.color);
            await page.waitForTimeout(400);
            await L.shootPage(page, shotFile);
            await page
                .getByRole("button", { name: "Cancel" })
                .first()
                .click()
                .catch(() => page.keyboard.press("Escape"));
        }
        return { created: false };
    }
    await openCreateUser(page);
    await page.fill("#cu-name", u.name);
    await page.fill("#cu-email", u.email);
    await page.fill("#cu-password", u.password);
    await setUserColor(page, u.color);
    if (u.admin)
        await page
            .locator("#cu-isadmin")
            .check()
            .catch(() => {});
    await page.waitForTimeout(300);
    if (shotFile) await L.shootPage(page, shotFile);
    await page
        .getByRole("button", { name: "Create", exact: true })
        .first()
        .click();
    await page.waitForTimeout(1500);
    return { created: true };
}

// read both tokens from the currently-open bot-keys dialog (visible values)
async function readTokens(page) {
    const text = await page
        .locator(".ui-dialog:visible")
        .first()
        .innerText()
        .catch(() => "");
    const inputVals = await page
        .locator(".ui-dialog:visible input")
        .evaluateAll((els) => els.map((e) => e.value).filter(Boolean))
        .catch(() => []);
    const seen = [],
        push = (s) =>
            (String(s).match(/(?:rak_)?[a-f0-9]{40,}/g) || []).forEach((t) => {
                if (!seen.includes(t)) seen.push(t);
            });
    push(text);
    inputVals.forEach(push);
    return seen;
}

// create a bot (idempotent). formShot = screenshot the create form; keysShot =
// screenshot the auto-opened keys dialog WITH VISIBLE tokens (the real result of
// creating a bot). For an existing bot, keys are revealed via Regenerate.
async function ensureBot(page, b, { formShot, keysShot } = {}) {
    const exists = await userExists(page, b.name);
    if (!exists) {
        await openCreateUser(page);
        await page.locator("#cu-isagent").check();
        await page.waitForTimeout(400);
        await page.fill("#cu-name", b.name);
        await page.fill("#cu-gateway-url", b.gateway);
        await setUserColor(page, b.color);
        await page.waitForTimeout(300);
        if (formShot) await L.shootPage(page, formShot);
        await page
            .getByRole("button", { name: "Create", exact: true })
            .first()
            .click();
        // keys dialog auto-opens with the freshly-minted, VISIBLE tokens
        await page
            .getByRole("button", { name: "Close", exact: true })
            .first()
            .waitFor({ state: "visible", timeout: 10000 });
        await page.waitForTimeout(900);
        const seen = await readTokens(page);
        if (keysShot) await L.shootPage(page, keysShot); // dialog on backdrop with visible keys
        return {
            created: true,
            gateway: b.gateway,
            gwToTracker: seen[0] || null,
            trackerToGw: seen[1] || null,
            keysOpen: true,
        };
    }
    // exists: optionally shoot the form (fill + cancel), and reveal keys via Regenerate
    if (formShot) {
        await openCreateUser(page);
        await page.locator("#cu-isagent").check();
        await page.waitForTimeout(400);
        await page.fill("#cu-name", b.name);
        await page.fill("#cu-gateway-url", b.gateway);
        await setUserColor(page, b.color);
        await page.waitForTimeout(300);
        await L.shootPage(page, formShot);
        await page
            .getByRole("button", { name: "Cancel" })
            .first()
            .click()
            .catch(() => page.keyboard.press("Escape"));
        await page.waitForTimeout(400);
    }
    let seen = [];
    if (keysShot) {
        await L.gotoApp(page, `${L.BASE}/admin/users`);
        await L.settle(page);
        await page
            .locator("tr", { hasText: b.name })
            .first()
            .locator("button:has(.tabler-icon-key)")
            .first()
            .click();
        await page
            .locator(".ui-dialog:visible")
            .filter({ hasText: /credentials|token/i })
            .first()
            .waitFor({ state: "visible", timeout: 8000 });
        // regenerate both tokens so their values become visible again
        const regen = page
            .locator(".ui-dialog:visible")
            .getByRole("button", { name: /Regenerate/i });
        const cnt = await regen.count();
        for (let i = 0; i < cnt; i++) {
            await regen.nth(i).click();
            await page.waitForTimeout(900);
        }
        seen = await readTokens(page);
        await L.shootPage(page, keysShot);
        await page
            .getByRole("button", { name: "Close", exact: true })
            .first()
            .click()
            .catch(() => page.keyboard.press("Escape"));
    }
    return {
        created: false,
        gateway: b.gateway,
        gwToTracker: seen[0] || null,
        trackerToGw: seen[1] || null,
    };
}

function printEnv(log, name, b) {
    log(
        `─── gateway env for ${name} (save these — the tokens are shown ONCE) ───`,
    );
    log(`[${name}] GATEWAY_URL=${b.gateway || ""}`);
    if (b.gwToTracker)
        log(`[${name}] GATEWAY_TO_TRACKER_TOKEN=${b.gwToTracker}`);
    if (b.trackerToGw)
        log(`[${name}] TRACKER_TO_GATEWAY_TOKEN=${b.trackerToGw}`);
    if (!b.gwToTracker)
        log(
            `[${name}] (bot already existed — tokens are shown once; delete+recreate the bot, or Regenerate in its keys dialog)`,
        );
}

async function projectExists(page, name) {
    const r = await L.api(page, "GET", "/api/private/project");
    if (r.ok && Array.isArray(r.data)) {
        const p = r.data.find((x) => x.name === name);
        return p ? (p.idProject ?? p.id) : null;
    }
    return null;
}

async function getProject(page) {
    if (state.projectId) return state.projectId;
    if (process.env.CAPTURE_PROJECT)
        return (state.projectId = process.env.CAPTURE_PROJECT);
    const id = await projectExists(page, PROJECT_NAME);
    if (id) return (state.projectId = String(id));
    throw new Error(
        "no project yet — run create-project first (or set CAPTURE_PROJECT)",
    );
}

// Cycle tabs are <div role="button">; only Backlog is a <button> and it carries
// .sprint-tabs__pinned, so excluding that class leaves the real sprints. Closed
// sprints keep a tab but are useless as a rollover target, hence the extra :not.
const OPEN_SPRINT_TABS =
    ".sprint-tab:not(.sprint-tabs__pinned):not(.sprint-tab--closed)";
const ADD_SPRINT_BUTTON = "ui-button.sprint-tabs__pinned";
const CHARTS_TOGGLE = '[data-testid="kanban-charts-toggle"] button';
const CHARTS_BAND = '[data-testid="sprint-charts-band"]';

// Creates sprints via the "+ Sprint" dialog until `want` open ones exist. Idempotent
// across re-runs: earlier rollovers close sprints, so a step that needs a live one
// can't assume the seed step's sprints are still open.
async function ensureOpenSprints(page, want) {
    const count = () => page.locator(OPEN_SPRINT_TABS).count();
    for (let guard = 0; guard < want + 2 && (await count()) < want; guard++) {
        const add = page.locator(ADD_SPRINT_BUTTON).first();
        if (!(await add.count())) break;
        await add.scrollIntoViewIfNeeded();
        await add.click();
        const d = page.locator(".ui-dialog").first();
        await d.waitFor({ state: "visible", timeout: 8000 });
        await d
            .getByRole("button", { name: "Create", exact: true })
            .first()
            .click();
        await d.waitFor({ state: "hidden", timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(800);
    }
    return count();
}

async function getDemoIssue(page, pid) {
    if (state.demoIssue) return state.demoIssue;
    if (process.env.CAPTURE_DEMO_ISSUE)
        return (state.demoIssue = process.env.CAPTURE_DEMO_ISSUE);
    const r = await L.api(page, "GET", `/api/private/project/${pid}/issue`);
    const list = Array.isArray(r.data)
        ? r.data
        : (r.data?.items ?? r.data?.data ?? []);
    const hit = list.find((i) => i.idIssuePublic ?? i.publicId ?? i.id);
    if (!hit) throw new Error("no issues in project — run kickstart first");
    return (state.demoIssue = String(
        hit.idIssuePublic ?? hit.publicId ?? hit.id,
    ));
}

async function getShotIssue(page) {
    if (state.shotIssue) return state.shotIssue;
    const answer = (
        await L.promptLine("   issue public id to shoot → ")
    ).trim();
    if (!answer) throw new Error("no issue id given");
    return (state.shotIssue = answer);
}

async function openShotIssue(page) {
    const P = await getProject(page);
    const I = await getShotIssue(page);
    await L.gotoApp(page, `${L.BASE}/project/${P}/issue/${I}`);
    await L.settle(page);
    return { P, I };
}

// An Angular host element can be display:contents — Playwright calls it visible
// and clicks it fine, but it has no box of its own, so fall back to a child.
async function cursorMoveTo(page, cursor, locator, timeout = 12000) {
    await locator.waitFor({ state: "visible", timeout });
    await locator.scrollIntoViewIfNeeded();
    const target = (await locator.boundingBox())
        ? locator
        : locator.locator(":scope > *").first();
    const [x, y] = await L.centerOf(target);
    await cursor.moveTo(page, x, y);
}

async function cursorClick(page, cursor, locator, timeout = 12000) {
    await cursorMoveTo(page, cursor, locator, timeout);
    await page.waitForTimeout(250);
    await locator.click({ timeout });
}

// The feed auto-scrolls only once, on first load — anything streaming in later
// lands below the fold unless we keep pinning it.
async function feedToBottom(page) {
    await page
        .locator("app-issue-activity-feed .feed-scroll")
        .first()
        .evaluate((el) => {
            el.scrollTop = el.scrollHeight;
        })
        .catch(() => {});
}

async function watchFeed(page, ms, everyMs = 1200) {
    const until = Date.now() + ms;
    while (Date.now() < until) {
        await feedToBottom(page);
        await page.waitForTimeout(everyMs);
    }
}

async function setRunCardOpen(page, cursor, wantOpen) {
    const card = page.locator(".agent-run-card").first();
    await card.waitFor({ state: "visible", timeout: 20000 });
    const isOpen = await card
        .evaluate((el) => el.classList.contains("is-open"))
        .catch(() => false);
    if (isOpen === wantOpen) return card;
    await cursorClick(page, cursor, card.locator(".card-summary").first());
    await page.waitForTimeout(900);
    return card;
}

async function getRunVideoIssue(page) {
    if (state.runVideoIssue) return state.runVideoIssue;
    const answer = (
        await L.promptLine("   issue public id for the agent-run clip → ")
    ).trim();
    if (!answer) throw new Error("no issue id given");
    return (state.runVideoIssue = answer);
}

// Recording starts before the run reaches the phase we want to film; the wait is
// cut off by mark(), so keep every poll here ahead of the mark() call.
async function waitRunPhase(page, pid, pub, phases, timeoutMs = 600000) {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
        const r = await L.api(
            page,
            "GET",
            `/api/private/project/${pid}/issue/${pub}/agent/run`,
        ).catch(() => null);
        const phase = r?.data?.phase ?? r?.data?.run?.phase;
        if (phase && phases.includes(phase)) return phase;
        await page.waitForTimeout(3000);
    }
    throw new Error(`run never reached ${phases.join("/")} on #${pub}`);
}

async function getOtherIssue(page, pid, exclude) {
    const r = await L.api(page, "GET", `/api/private/project/${pid}/issue`);
    const list = Array.isArray(r.data)
        ? r.data
        : (r.data?.items ?? r.data?.data ?? []);
    const hit = list
        .map((i) => String(i.idIssuePublic ?? i.publicId ?? i.id))
        .find((id) => id && id !== String(exclude));
    if (!hit) throw new Error("project has only one issue — need a second one");
    return hit;
}

async function openProjectSettings(page, panel) {
    const P = await getProject(page);
    await L.gotoApp(page, `${L.BASE}/project/${P}/settings`);
    await L.settle(page);
    const comp = page.locator(panel).first();
    await comp.waitFor({ state: "visible", timeout: 15000 });
    await comp.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    return comp;
}

async function openIssueList(page) {
    const P = await getProject(page);
    await L.gotoApp(page, `${L.BASE}/project/${P}/issue/view/table`);
    await L.settle(page);
    return P;
}

// ─────────────────────────────────── wiki ───────────────────────────────────

// Demo wiki for the DevToolbox project. Parents come before their children;
// `tasks` are public task numbers linked to the page by hand.

const WIKI_HOME_SLUG = "devtoolbox";

const WIKI_SHARED_PAGES = [
    {
        slug: "commit-messages",
        title: "Commit messages",
        agentAccess: "always",
        summary: "Conventional Commits: type, scope, short imperative subject.",
        body: `Every commit follows **Conventional Commits**.

\`\`\`text
feat(jwt-decoder): show the expiry as a relative time
\`\`\`

| Type | Use it for |
| --- | --- |
| \`feat\` | a change users notice |
| \`fix\` | a bug fix |
| \`test\` | tests only |
| \`chore\` | build, CI, tooling |

- Subject in the imperative, no full stop, at most 72 characters.
- Reference the task in the body: \`Refs #12\`.

> [!TIP]
> Agents read this page on every run, so their commits follow it too.
`,
    },
    {
        slug: "code-review-checklist",
        title: "Code review checklist",
        agentAccess: "on_demand",
        summary: "What a reviewer checks before approving a pull request.",
        body: `Before you approve a pull request:

- [x] The task is linked and its acceptance criteria are met
- [x] New logic has unit tests
- [ ] No secrets, tokens or personal data in the diff
- [ ] Commit messages follow [[shared:Commit messages]]

> [!IMPORTANT]
> Ask for changes when tests are missing, even for small fixes.
`,
    },
    {
        slug: "security-basics",
        title: "Security basics",
        agentAccess: "on_demand",
        summary: "Everything runs in the browser; nothing leaves the page.",
        body: `DevToolbox tools never send user input anywhere.

- All processing happens in the browser.
- No analytics on tool inputs, ever.
- Tokens pasted into the JWT Decoder stay in memory only.

> [!CAUTION]
> Never log the contents of a text field, not even in development builds.
`,
    },
];

const WIKI_PROJECT_PAGES = [
    {
        slug: "devtoolbox",
        title: "DevToolbox",
        agentAccess: "always",
        summary: "What DevToolbox is, how it is built and where to start.",
        body: `**DevToolbox** is a small single-page app with everyday developer utilities.
Each tool is a self-contained folder plugged into a shared shell.

## Stack

| Part | Choice |
| --- | --- |
| Build | Vite + TypeScript |
| Tests | Vitest |
| Hosting | static files behind a CDN |

## Where to start

1. Read [[Architecture]] to see how tools are registered.
2. Pick a tool under [[Tools]].
3. Follow [[shared:Commit messages]] and the [[shared:Code review checklist]].

> [!NOTE]
> This page is the wiki home page, so **Wiki** in the project menu opens it.
`,
    },
    {
        slug: "architecture",
        parent: "devtoolbox",
        title: "Architecture",
        agentAccess: "on_demand",
        summary: "App shell, tool registry and the tool manifest contract.",
        tasks: [2, 3],
        body: `The app shell (#2) renders a sidebar and one route per tool.
Tools register themselves in the **tool registry** (#3).

## Tool manifest

\`\`\`ts
const manifest: ToolManifest = {
    id: 'base64',
    title: 'Base64',
    load: () => import('./ui'),
};
\`\`\`

Every tool keeps its pure functions in \`logic.ts\` and its view in \`ui.ts\`,
so the logic can be tested without a browser.
`,
    },
    {
        slug: "tools",
        parent: "devtoolbox",
        title: "Tools",
        agentAccess: "on_demand",
        summary: "Index of all tools in the toolbox.",
        body: `| Tool | What it does |
| --- | --- |
| [[JSON Formatter]] | validate, pretty-print and minify JSON |
| [[Base64]] | encode and decode text, Unicode-safe |
| [[JWT Decoder]] | read a token's header, payload and expiry |
| [[Hash Generator]] | MD5 and SHA-256 of text or files |
| [[Color Converter]] | HEX, RGB and HSL with contrast ratio |
| [[UUID Generator]] | random v4 UUIDs |
| [[Numeric ID Generator]] | random numeric IDs of a chosen length |
`,
    },
    {
        slug: "json-formatter",
        parent: "tools",
        title: "JSON Formatter",
        agentAccess: "on_demand",
        summary: "Validate, pretty-print and minify JSON.",
        tasks: [5, 6, 7],
        body: `Two panes: raw JSON on the left, the formatted result on the right.

## Behaviour

- Invalid JSON shows the **line and column** of the first error.
- Indent is 2 spaces by default; 4 and tab are options.
- **Minify** removes all whitespace outside strings.

## Code

| File | Contents |
| --- | --- |
| \`tools/json-formatter/logic.ts\` | \`validateJson\`, \`formatJson\`, \`minifyJson\` |
| \`tools/json-formatter/ui.ts\` | the two-pane view |

> [!WARNING]
> Inputs over 5 MB are formatted in a worker so the page stays responsive.

See also [[Base64]] for encoding the result.
`,
    },
    {
        slug: "base64",
        parent: "tools",
        title: "Base64",
        agentAccess: "on_demand",
        summary: "Encode and decode text, Unicode-safe.",
        tasks: [8, 9, 10],
        body: `Encodes text to Base64 and back with one toggle.

- Text is encoded as **UTF-8** first, so emoji and CJK round-trip.
- Decoding invalid input shows an error instead of garbage.
- A URL-safe variant swaps \`+/\` for \`-_\`.

\`\`\`ts
encode('héllo') // 'aMOpbGxv'
\`\`\`
`,
    },
    {
        slug: "jwt-decoder",
        parent: "tools",
        title: "JWT Decoder",
        agentAccess: "on_demand",
        summary: "Read a token's header, payload and expiry.",
        tasks: [11, 12, 13],
        body: `Paste a JWT to see its **header**, **payload** and **signature** side by side.

- \`exp\` and \`iat\` are shown as dates and as "expires in 2 h".
- Expired tokens get a red badge.
- The signature is **not** verified; there is no key in the browser.

> [!CAUTION]
> Tokens stay in memory only. See [[shared:Security basics]].
`,
    },
    {
        slug: "hash-generator",
        parent: "tools",
        title: "Hash Generator",
        agentAccess: "on_demand",
        summary: "MD5 and SHA-256 of text or files.",
        tasks: [14, 15, 16],
        body: `Hashes text or a dropped file.

| Algorithm | Source |
| --- | --- |
| SHA-256 | Web Crypto (\`crypto.subtle\`) |
| MD5 | small bundled implementation |

Known value for tests: MD5 of an empty string is
\`d41d8cd98f00b204e9800998ecf8427e\`.
`,
    },
    {
        slug: "color-converter",
        parent: "tools",
        title: "Color Converter",
        agentAccess: "on_demand",
        summary: "HEX, RGB and HSL with a contrast ratio check.",
        tasks: [17, 18, 19],
        body: `Edit any of HEX, RGB or HSL and the other two follow, with a live preview.

## Contrast

The WCAG contrast ratio against white and black is shown next to the preview.

| Ratio | Meaning |
| --- | --- |
| 4.5 : 1 | AA for normal text |
| 7 : 1 | AAA for normal text |

- [x] HEX ↔ RGB
- [x] RGB ↔ HSL
- [ ] Alpha channel
`,
    },
    {
        slug: "uuid-generator",
        parent: "tools",
        title: "UUID Generator",
        agentAccess: "on_demand",
        summary: "Random version 4 UUIDs.",
        tasks: [27, 28],
        body: `Generates random **v4** UUIDs with \`crypto.randomUUID()\`.

- One click copies the value.
- Optional: upper case, no dashes.
`,
    },
    {
        slug: "numeric-id-generator",
        parent: "tools",
        title: "Numeric ID Generator",
        agentAccess: "on_demand",
        summary: "Random numeric IDs of a chosen length or range.",
        tasks: [29, 30, 31],
        body: `Generates random numbers either **by length** (e.g. 6 digits) or **by range**
(min and max sliders).

> [!NOTE]
> A 6-digit ID never starts with 0, so it really has 6 digits.
`,
    },
    {
        slug: "release-and-ci",
        title: "Release and CI",
        agentAccess: "on_demand",
        summary: "Pipeline stages and how to ship a release.",
        tasks: [21, 22],
        body: `Every push runs **lint → test → build** (#21).

## Shipping a release

1. Merge to \`main\` with a green pipeline.
2. Tag the commit: \`git tag v1.4.0\`.
3. The deploy job (#22) uploads \`dist/\` and purges the CDN.

> [!WARNING]
> Do not deploy on Friday afternoon.
`,
    },
];

// Second version of one page, so History has something to show.
const WIKI_REVISION = {
    slug: "json-formatter",
    note: "Document the worker limit and the indent options",
    replace: [
        [
            "Indent is 2 spaces by default; 4 and tab are options.",
            "Indent is 2 spaces by default; 4 spaces and tab are options.",
        ],
        ["Inputs over 5 MB", "Inputs over 2 MB"],
    ],
};

async function wikiTree(page, P) {
    const r = await L.api(page, "GET", `/api/private/project/${P}/wiki/tree`);
    if (!r.ok) throw new Error(`loading the wiki tree failed: ${r.status}`);
    return r.data;
}

// creates the pages whose slug is not in the space yet; returns slug → idPage
async function ensureWikiPages(page, P, space, pages, log) {
    const tree = await wikiTree(page, P);
    const idSpace = tree.spaces.find((s) => s.kind === space).idSpace;
    const bySlug = new Map(
        tree.nodes
            .filter((n) => n.idSpace === idSpace)
            .map((n) => [n.slug, n.idPage]),
    );
    for (const p of pages) {
        if (bySlug.has(p.slug)) continue;
        const r = await L.api(
            page,
            "POST",
            `/api/private/project/${P}/wiki/page`,
            {
                space,
                title: p.title,
                summary: p.summary,
                body: p.body,
                agentAccess: p.agentAccess,
                idParent: p.parent ? (bySlug.get(p.parent) ?? null) : null,
            },
        );
        if (!r.ok)
            throw new Error(
                `creating wiki page ${p.title} failed: ${r.status} ${JSON.stringify(r.data)}`,
            );
        bySlug.set(p.slug, r.data.idPage);
        log(`+ ${space}/${p.slug}`);
    }
    return bySlug;
}

async function ensureWikiRevision(page, P, log) {
    const r = await L.api(
        page,
        "GET",
        `/api/private/project/${P}/wiki/page/project/${WIKI_REVISION.slug}`,
    );
    if (!r.ok)
        throw new Error(`loading ${WIKI_REVISION.slug} failed: ${r.status}`);
    const current = r.data.page;
    if (current.versionNo > 1) return;
    let body = current.body;
    for (const [from, to] of WIKI_REVISION.replace)
        body = body.replace(from, to);
    const saved = await L.api(
        page,
        "PUT",
        `/api/private/wiki/page/${current.idPage}`,
        {
            baseVersion: current.versionNo,
            title: current.title,
            summary: current.summary,
            body,
            agentAccess: current.agentAccess,
            note: WIKI_REVISION.note,
        },
    );
    if (!saved.ok)
        throw new Error(`saving ${WIKI_REVISION.slug} failed: ${saved.status}`);
    log(`~ ${WIKI_REVISION.slug} v2`);
}

async function ensureWikiTaskLinks(page, P, bySlug, log) {
    const r = await L.api(page, "GET", `/api/private/project/${P}/issue`);
    const list = Array.isArray(r.data)
        ? r.data
        : (r.data?.items ?? r.data?.data ?? []);
    const idIssueOf = new Map(list.map((i) => [i.idIssuePublic, i.idIssue]));
    for (const p of WIKI_PROJECT_PAGES) {
        for (const publicId of p.tasks ?? []) {
            const idIssue = idIssueOf.get(publicId);
            const idPage = bySlug.get(p.slug);
            if (!idIssue || !idPage) continue;
            const links = await L.api(
                page,
                "GET",
                `/api/private/issue/${idIssue}/wiki`,
            );
            if ((links.data ?? []).some((link) => link.idPage === idPage))
                continue;
            await L.api(page, "POST", `/api/private/issue/${idIssue}/wiki`, {
                idPage,
            });
            log(`# ${publicId} ↔ ${p.slug}`);
        }
    }
}

// opens a wiki path in the default layout: tree shown, reading width
async function openWikiPage(page, P, path) {
    await L.gotoApp(page, `${L.BASE}/project/${P}/wiki`);
    await page.evaluate(() => {
        localStorage.removeItem("sidePanelHidden");
        localStorage.removeItem("wiki.fullWidth");
    });
    await L.gotoApp(page, `${L.BASE}/project/${P}/wiki/${path}`);
    await L.settle(page);
}

// Folds the left menu into the icon rail for one shot, so the wiki gets the width.
// The store reads the flag on load; the next gotoApp picks it up.
async function withRail(page, shoot) {
    await page.evaluate(() => localStorage.setItem("sideMenuCollapsed", "1"));
    try {
        await shoot();
    } finally {
        await page.evaluate(() =>
            localStorage.setItem("sideMenuCollapsed", "0"),
        );
    }
}

const WIKI_TASK = 5;

// Placeholder titles typed while testing the tracker, renamed by tidy-demo-tasks.
const DEMO_TITLE_FIXES = {
    Analysis: "Analyse bundle size regressions after the Vite upgrade",
    Release: "Prepare the v1.0 release",
    "Color Converter": "Color Converter tool",
    Tools: "Developer tools catalogue",
};
const DEMO_JUNK_TAGS = ["blabla"];

// ─────────────────────────────── agent chat seed ───────────────────────────────

const CHAT_API = "/api/private/agent/conversation";
// A local model can take minutes per answer; every turn waits up to this long.
const CHAT_TURN_TIMEOUT_MS = Number(
    process.env.CAPTURE_CHAT_TIMEOUT_MS || 15 * 60 * 1000,
);

// The agents that answer: the demo bots, or any two working agents of the stack
// (CAPTURE_CHAT_AGENTS="Agent 003,Agent 007").
const [CHAT_AGENT, CHAT_AGENT_OTHER] = (
    process.env.CAPTURE_CHAT_AGENTS || `${BOTS[0].name},${BOTS[1].name}`
)
    .split(",")
    .map((name) => name.trim());

// The conversations the agent chat screenshots show. Each one asks something only
// the project's own tracker data answers (sprint, wiki, backlog), except the last,
// which has no project and stays unread so the menu badge has something to count.
const CHATS = {
    sprint: {
        bot: CHAT_AGENT,
        inProject: true,
        pin: true,
        read: true,
        messages: [
            "Which tasks in the current sprint are still open, and who works on them?",
            "Which of them do the others wait for? Link the task ids so I can open them.",
        ],
    },
    security: {
        bot: CHAT_AGENT,
        inProject: true,
        read: true,
        messages: [
            "Does the JWT Decoder task follow the rules on our Security basics wiki page?",
        ],
        // Sent by the live-thinking shot, so the screenshot catches the turn running.
        liveFollowUp:
            "Quote the rule it is closest to breaking, and say what the task should add to stay within it.",
    },
    backlog: {
        bot: CHAT_AGENT,
        inProject: true,
        read: true,
        draft: true,
        messages: [
            "Do we have backlog tasks for the UUID and numeric ID generators from the wiki?",
        ],
    },
    general: {
        bot: CHAT_AGENT_OTHER,
        inProject: false,
        read: false,
        messages: [
            "When should a team squash commits before merging a pull request?",
        ],
    },
};

// The server titles a conversation with the first 80 characters of its first message.
function chatTitle(chat) {
    return chat.messages[0].split(/\s+/).join(" ").slice(0, 80);
}

async function chatAgents(page, idProject) {
    const query = idProject ? `?idProject=${idProject}` : "";
    const r = await L.api(page, "GET", `${CHAT_API}/agents${query}`);
    if (!r.ok) throw new Error(`loading chat agents failed: ${r.status}`);
    return r.data ?? [];
}

async function findChat(page, chat) {
    const r = await L.api(page, "GET", CHAT_API);
    if (!r.ok) throw new Error(`loading conversations failed: ${r.status}`);
    return (r.data ?? []).find((c) => c.title === chatTitle(chat)) ?? null;
}

async function requireChat(page, key) {
    const conversation = await findChat(page, CHATS[key]);
    if (!conversation)
        throw new Error(
            `conversation "${key}" missing — run agent-chat-seed first`,
        );
    return conversation;
}

async function chatMessages(page, idConversation) {
    const r = await L.api(
        page,
        "GET",
        `${CHAT_API}/${idConversation}/message`,
    );
    if (!r.ok) throw new Error(`loading messages failed: ${r.status}`);
    return r.data ?? [];
}

// Waits until the agent answers the newest owner message with a message of `kind`;
// a system error line after it fails the step instead of waiting out the timeout.
async function waitChatAnswer(page, idConversation, kind, log) {
    const deadline = Date.now() + CHAT_TURN_TIMEOUT_MS;
    let lastLog = 0;
    while (Date.now() < deadline) {
        const messages = await chatMessages(page, idConversation);
        let lastAsk = -1;
        messages.forEach((m, i) => {
            if (m.author === "user") lastAsk = i;
        });
        const after = messages.slice(lastAsk + 1);
        const error = after.find(
            (m) => m.author === "system" && m.kind === "error",
        );
        if (error) throw new Error(`the turn failed: ${error.body}`);
        const answer = after.find(
            (m) => m.author === "agent" && m.kind === kind,
        );
        if (answer) return answer;
        if (Date.now() - lastLog > 30000) {
            log(`waiting for ${kind} in conversation ${idConversation}…`);
            lastLog = Date.now();
        }
        await page.waitForTimeout(3000);
    }
    throw new Error(
        `no ${kind} answer within ${CHAT_TURN_TIMEOUT_MS / 1000}s`,
    );
}

async function sendChat(page, idConversation, message, log) {
    const r = await L.api(
        page,
        "POST",
        `${CHAT_API}/${idConversation}/message`,
        { message },
    );
    if (!r.ok) throw new Error(`sending a message failed: ${r.status}`);
    return waitChatAnswer(page, idConversation, "text", log);
}

// Creates the conversation and plays its messages; an existing one only gets the
// messages it does not hold yet, so a re-run continues where a timeout stopped it.
async function ensureChat(page, P, chat, log) {
    let conversation = await findChat(page, chat);
    if (!conversation) {
        const agents = await chatAgents(page, chat.inProject ? P : null);
        const agent = agents.find((a) => a.name === chat.bot);
        if (!agent)
            throw new Error(
                `${chat.bot} is not offered for chat — it must be a member of ${PROJECT_NAME} (project-teams step)`,
            );
        const r = await L.api(page, "POST", CHAT_API, {
            idUserAgent: agent.idUser,
            idProject: chat.inProject ? Number(P) : null,
        });
        if (!r.ok)
            throw new Error(`creating a conversation failed: ${r.status}`);
        conversation = r.data;
        log(`created "${chatTitle(chat)}" (id ${conversation.idConversation})`);
    }
    const id = conversation.idConversation;
    const sent = (await chatMessages(page, id)).filter(
        (m) => m.author === "user",
    );
    for (const message of chat.messages.slice(sent.length)) {
        log(`asking ${chat.bot}: ${message}`);
        await sendChat(page, id, message, log);
    }
    if (chat.draft) {
        const messages = await chatMessages(page, id);
        if (!messages.some((m) => m.kind === "task_draft")) {
            const answer = messages.filter((m) => m.author === "agent").at(-1);
            const r = await L.api(page, "POST", `${CHAT_API}/${id}/task-draft`, {
                idMessage: answer.idMessage,
            });
            if (!r.ok)
                throw new Error(`asking for a task draft failed: ${r.status}`);
            log("asked for a task draft");
            await waitChatAnswer(page, id, "task_draft", log);
        }
    }
    if (chat.pin)
        await L.api(page, "PUT", `${CHAT_API}/${id}/pin`, { isPinned: true });
    if (chat.read) await L.api(page, "POST", `${CHAT_API}/${id}/read`, {});
    return id;
}

async function openChat(page, key) {
    const conversation = await requireChat(page, key);
    await L.gotoApp(
        page,
        `${L.BASE}/agent-chat/${conversation.idConversation}`,
    );
    await page
        .locator('[data-testid="chat-header-title"]')
        .waitFor({ state: "visible", timeout: 15000 });
    await L.settle(page);
    return conversation;
}

// ─────────────────────────────────── steps ───────────────────────────────────
// Each: { id, type, title, file, run(ctx) }. ctx = { page, cursor, mark, log }.

const STEPS = [
    // ── A · Users & access ──
    {
        id: "login-shot",
        type: "screenshot",
        file: "login.png",
        title: "Login page (pre-auth)",
        run: async ({ page }) => {
            // the one shot that SHOULD be on /login — log out first, then screenshot directly
            await page.goto(`${L.BASE}/login`, {
                waitUntil: "domcontentloaded",
            });
            await page
                .evaluate(() => localStorage.removeItem("Authorization"))
                .catch(() => {});
            await page.goto(`${L.BASE}/login`, { waitUntil: "networkidle" });
            await page
                .waitForSelector('[formcontrolname="email"]', {
                    timeout: 10000,
                })
                .catch(() => {
                    throw new Error(
                        "login form not found — is the app up? (proxy/client may be returning 502)",
                    );
                });
            await L.settle(page);
            await page.screenshot({ path: `${L.IMG}/login.png` });
        },
    },

    {
        id: "register",
        type: "generate",
        title: "Register the first admin (John Snow) — skips if he exists",
        run: async ({ page, log }) => {
            try {
                await L.loginAs(page, ADMIN.email, ADMIN.password);
                log("admin already exists — skipped registration");
                return;
            } catch {
                /* fresh stack — register */
            }
            await page.goto(`${L.BASE}/register`, { waitUntil: "networkidle" });
            if (!(await page.locator('[formcontrolname="email"]').count()))
                throw new Error(
                    "no register form at /register — is the app up / is registration still open?",
                );
            await page.fill('[formcontrolname="name"]', ADMIN.name);
            await page.fill('[formcontrolname="email"]', ADMIN.email);
            await page.fill('[formcontrolname="password"]', ADMIN.password);
            await page.fill('[formcontrolname="password2"]', ADMIN.password); // confirm password
            const [res] = await Promise.all([
                page
                    .waitForResponse(
                        (r) => r.url().includes("/api/public/register"),
                        { timeout: 20000 },
                    )
                    .catch(() => null),
                page.locator('button[type="submit"]').first().click(),
            ]);
            if (res && !res.ok())
                throw new Error(
                    `register failed: POST /api/public/register → ${res.status()}`,
                );
            await page.waitForTimeout(1500);
            await L.loginAs(page, ADMIN.email, ADMIN.password);
            log("registered + logged in as admin");
        },
    },

    {
        id: "user-baratheon",
        type: "generate",
        title: "Create user Robert Baratheon (admin)",
        run: async ({ page, log }) => {
            const r = await ensureUser(page, PEOPLE[0]);
            log(r.created ? "created" : "already exists — skipped");
        },
    },

    {
        id: "create-user-dialog",
        type: "screenshot",
        file: "create-user-dialog.png",
        title: "Create Robert Stark (admin) + shoot the filled form",
        run: async ({ page }) => {
            await ensureUser(page, PEOPLE[1], "create-user-dialog.png");
        },
    },

    {
        id: "bot-qwen",
        type: "generate",
        title: "Create bot Qwen (qwen gateway)",
        run: async ({ page, log }) => {
            const r = await ensureBot(page, BOTS[0]);
            state.bots.Qwen = r;
            if (r.keysOpen)
                await page
                    .getByRole("button", { name: "Close", exact: true })
                    .first()
                    .click()
                    .catch(() => {});
            printEnv(log, "Qwen", r);
        },
    },

    {
        id: "bot-create",
        type: "screenshot",
        file: ["agent-create.png", "agent-keys.png"],
        title: "Create bot Glm → create form + auto keys dialog (visible tokens) + env dump",
        run: async ({ page, log }) => {
            const r = await ensureBot(page, BOTS[1], {
                formShot: "agent-create.png",
                keysShot: "agent-keys.png",
            });
            state.bots.Glm = r;
            if (r.keysOpen)
                await page
                    .getByRole("button", { name: "Close", exact: true })
                    .first()
                    .click()
                    .catch(() => {});
            printEnv(log, "Glm", r);
        },
    },

    {
        id: "teams",
        type: "generate",
        title: "Teams: Developers (bots) + Managers (people)",
        run: async ({ page, log }) => {
            await L.gotoApp(page, `${L.BASE}/admin/users`);
            await L.settle(page);
            const panel = page.locator("app-admin-teams");
            const ensureTeam = async (teamName, color) => {
                if (
                    await panel
                        .locator(".team-list", { hasText: teamName })
                        .count()
                ) {
                    log(`${teamName} exists — skipped`);
                    return;
                }
                await panel
                    .getByRole("button", { name: "Create team" })
                    .first()
                    .click();
                const d = page.locator(".ui-dialog").first();
                await d.waitFor({ state: "visible", timeout: 8000 });
                await d.locator("#td-name").fill(teamName);
                await d.locator("#td-color").evaluate((el, v) => {
                    el.value = v;
                    el.dispatchEvent(new Event("input", { bubbles: true }));
                    el.dispatchEvent(new Event("change", { bubbles: true }));
                }, color);
                await page.waitForTimeout(300);
                await d
                    .getByRole("button", { name: "Save", exact: true })
                    .first()
                    .click();
                await page.waitForTimeout(1000);
                log(`created ${teamName} (${color})`);
            };
            await ensureTeam("Developers", "#a5b4fc"); // indigo (pastel)
            await ensureTeam("Managers", "#6ee7b7"); // emerald (pastel)
            // add members (idempotent): bots → Developers, people → Managers
            const addMembers = async (teamName, names) => {
                await panel
                    .locator(".team-list > div", { hasText: teamName })
                    .first()
                    .click();
                await page.waitForTimeout(600);
                for (const name of names) {
                    if (
                        await page
                            .locator("app-admin-teams tbody tr", {
                                hasText: name,
                            })
                            .count()
                    ) {
                        log(`${teamName}: ${name} already a member`);
                        continue;
                    }
                    await panel
                        .getByRole("button", { name: "Add member" })
                        .first()
                        .click();
                    await page.waitForTimeout(500);
                    const opt = page
                        .locator(".cdk-overlay-container")
                        .getByText(name, { exact: true })
                        .first();
                    if (!(await opt.count())) {
                        log(
                            `${teamName}: ${name} not available (create the user first) — skipped`,
                        );
                        await page.keyboard.press("Escape");
                        continue;
                    }
                    await opt.click();
                    await page.waitForTimeout(700);
                    log(`${teamName}: added ${name}`);
                }
            };
            await addMembers("Developers", ["Glm", "Qwen"]);
            await addMembers("Managers", [
                "John Snow",
                "Robert Baratheon",
                "Robert Stark",
            ]);
        },
    },

    {
        id: "admin-users",
        type: "screenshot",
        file: "admin-users.png",
        title: "Admin → users panel (not the teams panel below it)",
        run: async ({ page }) => {
            await L.gotoApp(page, `${L.BASE}/admin/users`);
            await L.settle(page);
            await L.shootElement(page, "section.panel", "admin-users.png");
        },
    },

    {
        id: "admin-teams",
        type: "screenshot",
        file: "admin-teams.png",
        title: "Admin → teams panel (team selected)",
        run: async ({ page }) => {
            await L.gotoApp(page, `${L.BASE}/admin/users`);
            await L.settle(page);
            const panel = page.locator("app-admin-teams").first();
            await panel.waitFor({ state: "visible", timeout: 10000 });
            await panel
                .locator(".team-list > div")
                .first()
                .click()
                .catch(() => {});
            await page.waitForTimeout(700);
            await panel.screenshot({ path: `${L.IMG}/admin-teams.png` });
        },
    },

    // ── B · Project + backlog ──
    {
        id: "create-project",
        type: "generate",
        title: `Create empty project "${PROJECT_NAME}"`,
        run: async ({ page, log }) => {
            const existing = await projectExists(page, PROJECT_NAME);
            if (existing) {
                state.projectId = String(existing);
                log(`exists (id ${existing}) — reused`);
                return;
            }
            await L.gotoApp(page, `${L.BASE}/`).catch(() => {});
            await page.locator("button:has(.tabler-icon-plus)").first().click();
            await page.waitForTimeout(700);
            await page.fill("#project-title", PROJECT_NAME);
            await page.waitForTimeout(300);
            const [res] = await Promise.all([
                page
                    .waitForResponse(
                        (r) =>
                            /\/api\/private\/project\b/.test(r.url()) &&
                            r.request().method() === "POST",
                        { timeout: 15000 },
                    )
                    .catch(() => null),
                page
                    .getByRole("button", { name: "Save", exact: true })
                    .first()
                    .click(),
            ]);
            await page.waitForTimeout(1500);
            let id = null;
            try {
                id = (await res?.json())?.idProject;
            } catch {
                /* */
            }
            if (!id) id = await projectExists(page, PROJECT_NAME);
            state.projectId = String(id);
            log(`created (id ${id})`);
        },
    },

    {
        id: "project-teams",
        type: "generate",
        title: "Add both teams (Developers + Managers) to the project members",
        run: async ({ page, log }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/settings`);
            await L.settle(page);
            const comp = page.locator("app-project-members").first();
            await comp.waitFor({ state: "visible", timeout: 15000 });
            for (const team of ["Developers", "Managers"]) {
                if (await comp.locator("tr", { hasText: team }).count()) {
                    log(`${team} already a project member`);
                    continue;
                }
                await page
                    .getByRole("button", { name: "Add team" })
                    .first()
                    .click();
                await page.waitForTimeout(400);
                const opt = page
                    .locator(".cdk-overlay-container")
                    .getByText(team, { exact: true })
                    .first();
                if (!(await opt.count())) {
                    log(`${team} not available — skipped`);
                    await page.keyboard.press("Escape");
                    continue;
                }
                await opt.click();
                await page.waitForTimeout(800);
                log(`added team ${team}`);
            }
        },
    },

    {
        id: "kickstart",
        type: "video",
        file: "kickstart.webm",
        title: "AI Project Builder → backlog (5 tools) → parent Medium → accept → table",
        run: async ({ page, cursor, mark, log }) => {
            const P = await getProject(page);
            const DESC =
                "DevToolbox — a single-page web app that hosts a collection of small, independent developer utilities. " +
                "Each tool is fully self-contained in its own folder under tools/<tool-name>/ with its own UI, logic, and tests, " +
                "and shares no files with other tools. Build these tools as separate, independent tasks: JSON Formatter & Validator, " +
                "Base64 Encode/Decode, JWT Decoder, Hash Generator (MD5/SHA-256), Color Converter (HEX/RGB/HSL). " +
                'Add one parent task "App shell & tool registry" that the individual tools plug into without editing shared code.';
            await L.gotoApp(page, `${L.BASE}/project/${P}/project-builder`);
            await L.settle(page);
            await cursor.ensure(page);
            mark();
            await page.waitForTimeout(600);
            const boxOf = async (loc) => {
                let b = await loc
                    .first()
                    .boundingBox()
                    .catch(() => null);
                if (!b)
                    b = await loc
                        .first()
                        .locator("ui-select, .ui-select, input, button")
                        .first()
                        .boundingBox()
                        .catch(() => null);
                return b;
            };
            // A missing box used to be swallowed (`if (b)`), which left the cursor frozen
            // wherever it last was — on video that reads as "the cursor vanished under the
            // dropdown". Fail loudly instead; the TUI can retry the step.
            const move = async (loc, what) => {
                const b = await boxOf(loc);
                if (!b)
                    throw new Error(
                        `cursor move failed: no bounding box for ${what} — the clip would show a frozen cursor`,
                    );
                await cursor.moveTo(
                    page,
                    Math.round(b.x + b.width / 2),
                    Math.round(b.y + b.height / 2),
                );
            };
            // cursor-aware dropdown pick: glide to the trigger, open it, glide to the
            // option in the CDK overlay, then click it (so the video shows the pointer
            // land on both the box AND the chosen item).
            const pick = async (dropdownLoc, optionText) => {
                await move(dropdownLoc, `dropdown trigger for "${optionText}"`);
                await dropdownLoc.first().click();
                await page.waitForTimeout(450);
                const opt = page
                    .locator(".cdk-overlay-container")
                    .getByText(optionText, { exact: false })
                    .first();
                await opt.waitFor({ state: "visible", timeout: 6000 });
                await cursor.ensure(page); // panel just mounted — re-assert the cursor over it
                const b = await opt.boundingBox().catch(() => null);
                if (!b)
                    throw new Error(
                        `cursor move failed: option "${optionText}" has no bounding box`,
                    );
                await cursor.moveTo(
                    page,
                    Math.round(b.x + b.width / 2),
                    Math.round(b.y + b.height / 2),
                );
                await page.waitForTimeout(200);
                await opt.click();
                await page.waitForTimeout(400);
            };
            const ta = page.locator("textarea").first();
            await move(ta, "description textarea");
            await ta.click();
            await ta.fill(DESC);
            await page.waitForTimeout(600);
            await pick(page.locator("app-state-dropdown").first(), "New");
            await pick(page.locator("app-severity-dropdown").first(), "Low");
            const genBtn = page
                .getByRole("button", { name: "Generate Backlog" })
                .first();
            await move(genBtn, "Generate Backlog button");
            await page.waitForTimeout(300);
            await genBtn.click();
            const ok = await page
                .locator("app-staged-issue-tree")
                .first()
                .waitFor({ state: "visible", timeout: 240000 })
                .then(() => true)
                .catch(() => false);
            if (!ok)
                throw new Error(
                    "kickstart AI did not return a backlog (flaky — retry, or record this clip manually with Kap)",
                );
            await page.waitForTimeout(1500);
            await pick(
                page
                    .locator("app-staged-issue-tree app-severity-dropdown")
                    .first(),
                "Medium",
            );
            const acceptBtn = page
                .getByRole("button", { name: /Accept All|Accept/ })
                .first();
            await move(acceptBtn, "Accept button");
            await page.waitForTimeout(300);
            await acceptBtn.click();
            await page
                .getByText(/Backlog Created/i)
                .first()
                .waitFor({ state: "visible", timeout: 60000 })
                .catch(() => {});
            await page
                .locator("app-project-builder-step-success button")
                .first()
                .click()
                .catch(() => {});
            await page.waitForTimeout(1500);
            if (!/\/issue\/view/.test(page.url()))
                await L.gotoApp(
                    page,
                    `${L.BASE}/project/${P}/issue/view/table`,
                );
            await L.settle(page);
            await page.waitForTimeout(1500);
        },
    },

    {
        id: "quality",
        type: "screenshot",
        file: ["quality-low.png", "quality-high.png"],
        title: "Quality low + high (two throwaway tasks → AI check → shoot → delete)",
        run: async ({ page, log }) => {
            const P = await getProject(page);
            const states =
                (await L.api(page, "GET", `/api/private/project/${P}/state`))
                    .data || [];
            const sevs =
                (await L.api(page, "GET", `/api/private/project/${P}/severity`))
                    .data || [];
            const idState = states[0]?.idState,
                idSeverity = sevs[0]?.idSeverity;
            // a human member to assign the high task to → satisfies the Metadata dimension
            const mem =
                (await L.api(page, "GET", `/api/private/project/${P}/member`))
                    .data || {};
            const assignee =
                (mem.users || []).map((u) => u.idUser ?? u.id).find(Boolean) ||
                null;
            const mk = async (title, description, meta = {}) => {
                const r = await L.api(
                    page,
                    "POST",
                    `/api/private/project/${P}/issue`,
                    {
                        title,
                        description,
                        idState,
                        idSeverity,
                        estimated: 0,
                        tracked: 0,
                        ...meta,
                    },
                );
                return r.data?.idIssuePublic ?? r.data?.id;
            };
            const shootQ = async (idIssue, file) => {
                await L.gotoApp(
                    page,
                    `${L.BASE}/project/${P}/issue/${idIssue}`,
                );
                await L.settle(page);
                const panel = page.locator(".quality-panel").first();
                await panel.waitFor({ state: "visible", timeout: 10000 });
                // expand so dimensions/problems/suggestions render
                if (
                    await panel
                        .evaluate((el) =>
                            el.classList.contains("quality-panel--collapsed"),
                        )
                        .catch(() => false)
                ) {
                    await page
                        .locator(".quality-panel__header")
                        .first()
                        .click();
                    await page.waitForTimeout(500);
                }
                // run the AI check
                await panel
                    .getByRole("button", { name: /Check Quality|Re-check/ })
                    .first()
                    .click();
                // wait for the SCORE BADGE (report done) or an error — not the always-present empty status span
                const done = await L.raceVisible(
                    [
                        panel.locator(".quality-badge"),
                        panel.locator(".quality-panel__error"),
                    ],
                    90000,
                );
                if (done !== 0)
                    throw new Error(
                        "quality check failed/timed out (AI unavailable or rate-limited) — retry",
                    );
                await page.waitForTimeout(1300); // let dimensions/problems/suggestions finish rendering
                // isolate + full-page capture so a TALL panel (many problems/suggestions) is
                // shot whole instead of clipped by app-issue-info's scroll; strip border/radius.
                await L.shootElementFull(page, ".quality-panel", file, {
                    stripBorder: true,
                });
            };
            const del = async (id) => {
                if (id)
                    await L.api(
                        page,
                        "DELETE",
                        `/api/private/project/${P}/issue/${id}`,
                    );
            };

            // ── low: vague, no metadata → drags every dimension down ──
            let lowId;
            try {
                lowId = await mk(
                    "color thing",
                    "make the color tool work somehow",
                );
                await shootQ(lowId, "quality-low.png");
            } finally {
                await del(lowId);
            }

            // ── high: single-scope, full acceptance criteria, all metadata set
            // (assignee + estimated + state + severity) → maxes all 5 dimensions ──
            const HIGH_DESC = [
                "## Context",
                "Add a self-contained HEX/RGB/HSL color converter to the DevToolbox tool collection. It lives in its own folder and shares no code with other tools, matching the app-shell tool-registry contract.",
                "",
                "## Acceptance criteria",
                "- [ ] `tools/color-converter/` contains the tool UI, logic, and tests; no imports from sibling tools.",
                "- [ ] User enters a color as HEX (`#RRGGBB` / `#RGB` / `#RRGGBBAA`), RGB(A), or HSL(A); the other two formats update live.",
                "- [ ] Invalid input shows an inline validation message and does not update the other fields.",
                "- [ ] A preview swatch reflects the current color, including alpha over a checkerboard background.",
                '- [ ] A "copy" button copies the value of each format to the clipboard.',
                "- [ ] Registered in the tool registry so it appears in the app-shell tool list.",
                "",
                "## Technical notes",
                "- Pure conversion functions (`hexToRgb`, `rgbToHsl`, `hslToRgb`, …) with no DOM access, unit-tested independently.",
                "- Round-trip conversions must be stable (HEX→HSL→HEX returns the original within rounding).",
                "- Import only shared design tokens from `styles.scss`; no cross-tool dependencies.",
                "",
                "## Out of scope",
                "Named-color (CSS keyword) lookup and palette generation — separate tasks.",
                "",
                "## Definition of done",
                "All acceptance criteria met, unit tests green, tool reachable from the app shell.",
            ].join("\n");
            let highId;
            try {
                highId = await mk(
                    "Add a HEX/RGB/HSL color converter tool to DevToolbox",
                    HIGH_DESC,
                    { assignedTo: assignee, estimated: 480 },
                );
                await shootQ(highId, "quality-high.png");
            } finally {
                await del(highId);
            }
        },
    },

    {
        id: "split",
        type: "screenshot",
        file: [
            "split-dialog-before-generate.png",
            "split-dialog-after-generate.png",
        ],
        title: "Split dialog before + after generate (AI, not saved)",
        run: async ({ page }) => {
            const P = await getProject(page);
            const I = await getDemoIssue(page, P);
            const open = async (hint) => {
                await L.gotoApp(page, `${L.BASE}/project/${P}/issue/${I}`);
                await L.settle(page);
                await page
                    .locator("app-issue-info button:has(.tabler-icon-settings)")
                    .first()
                    .click();
                await page.waitForTimeout(400);
                await page.getByText("Split", { exact: true }).first().click();
                await page
                    .locator(".ui-dialog")
                    .first()
                    .waitFor({ state: "visible", timeout: 8000 });
                if (hint) {
                    await page
                        .locator(".ui-dialog textarea, .ui-dialog input")
                        .first()
                        .fill(hint);
                    await page.waitForTimeout(300);
                }
            };
            await open("separate parsing, formatting and error handling");
            await L.shootPage(page, "split-dialog-before-generate.png");
            await page
                .getByRole("button", { name: "Split with AI" })
                .first()
                .click();
            await page
                .locator(".children-list")
                .first()
                .waitFor({ state: "visible", timeout: 120000 });
            await page.waitForTimeout(1000);
            await L.shootPage(page, "split-dialog-after-generate.png");
            await page
                .getByRole("button", { name: "Cancel" })
                .first()
                .click()
                .catch(() => page.keyboard.press("Escape"));
        },
    },

    // ── C · Assignments · sprints · views ──
    {
        id: "assign",
        type: "generate",
        title: "Assign open tasks to people (round-robin, not bots)",
        run: async ({ page, log }) => {
            const P = await getProject(page);
            const mem =
                (await L.api(page, "GET", `/api/private/project/${P}/member`))
                    .data || {};
            const humans = (mem.users || []).filter(
                (u) =>
                    !u.isBot &&
                    !(u.email || "").endsWith("bots.local") &&
                    (u.idUser ?? u.id),
            );
            if (!humans.length) {
                log(
                    "no human members — run project-teams / create users first",
                );
                return;
            }
            const list =
                (await L.api(page, "GET", `/api/private/project/${P}/issue`))
                    .data?.items || [];
            let n = 0,
                target = 0;
            for (let i = 0; i < list.length; i += 2) {
                // ~half, deterministic round-robin
                const it = list[i];
                const u = humans[(i / 2) % humans.length];
                const pub = it.idIssuePublic ?? it.id;
                target++;
                // the update endpoint expects the FULL issue object, not a partial patch
                const r = await L.api(
                    page,
                    "PATCH",
                    `/api/private/project/${P}/issue/${pub}`,
                    { ...it, assignedTo: u.idUser ?? u.id },
                );
                if (r.ok) n++;
            }
            log(`assigned ${n}/${target} tasks across ${humans.length} people`);
        },
    },

    {
        id: "sprints",
        type: "generate",
        title: "Create sprints (current cycle + a past one)",
        run: async ({ page, log }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/view/kanban`);
            await L.settle(page);
            log(`open sprints now: ${await ensureOpenSprints(page, 2)}`);
        },
    },

    // ── all hands-on steps in one block: do them back-to-back in YOUR browser,
    // then the rest of the run is unattended (each one persists to the DB).
    {
        id: "distribute-sprints",
        type: "manual",
        title: "Distribute tasks into sprints (drag on the Board)",
        instructions:
            "In YOUR browser open the Board (Swimlane) of the DevToolbox project and drag a few tasks\ninto the current sprint + leave some in Backlog. This persists, so the script will see it.",
    },

    {
        id: "adjust-calendar",
        type: "manual",
        title: "Put some tasks on the calendar (so it isn't empty)",
        instructions:
            "In YOUR browser open the DevToolbox Calendar and drag a few tasks onto dates\n(or set their scheduled dates) so the calendar shows visible entries. This persists.",
    },

    {
        id: "adjust-gantt",
        type: "manual",
        title: "Arrange the Gantt nicely (task dates / durations / order)",
        instructions:
            "In YOUR browser open the DevToolbox Gantt and tidy the schedule (dates, durations, order)\nso the timeline reads well. This persists, so the script will capture it next.",
    },

    {
        id: "real-git",
        type: "manual",
        title: "Create a REAL git integration with a real token (list + agent PR need it)",
        instructions:
            "In YOUR browser: Project settings → Git integrations → New integration.\nFill a REAL host/repo + a REAL access token and SAVE. (Do NOT paste the token to me.)\nThis persists → the git-integration-settings list screenshot will show it.",
    },

    {
        id: "sprint-board",
        type: "screenshot",
        file: "sprint-board.png",
        title: "Board with sprint tab strip (Swimlane)",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/view/kanban`);
            await L.settle(page);
            await L.selectSwimlane(page);
            await L.shootPage(page, "sprint-board.png");
        },
    },

    {
        id: "sprint-charts",
        type: "screenshot",
        file: "sprint-charts.png",
        title: "Charts band above the board (burndown + velocity)",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/view/kanban`);
            await L.settle(page);
            await L.selectSwimlane(page);
            const toggle = page.locator(CHARTS_TOGGLE).first();
            await toggle.waitFor({ state: "visible", timeout: 10000 });
            if (await toggle.isDisabled())
                throw new Error(
                    "the Charts toggle is disabled — the project has no cycles",
                );
            if (!(await page.locator(CHARTS_BAND).count())) {
                await toggle.click();
            }
            const band = page.locator(CHARTS_BAND).first();
            await band.waitFor({ state: "visible", timeout: 10000 });
            await page.waitForTimeout(1200);
            await L.shootPage(page, "sprint-charts.png");
        },
    },

    {
        id: "sprint-create",
        type: "screenshot",
        file: "sprint-create.png",
        title: "New-sprint dialog (opened, not submitted)",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/view/kanban`);
            await L.settle(page);
            await L.selectSwimlane(page);
            const add = page.locator(ADD_SPRINT_BUTTON).first();
            await add.waitFor({ state: "visible", timeout: 10000 });
            await add.scrollIntoViewIfNeeded();
            await add.click();
            const d = page.locator(".ui-dialog").first();
            await d.waitFor({ state: "visible", timeout: 8000 });
            await page.waitForTimeout(600);
            await L.shootPage(page, "sprint-create.png");
            // Cancelled on purpose — this step only shoots the form. sprint-rollover seeds
            // the sprints it needs itself rather than depending on a side effect here.
            await page
                .getByRole("button", { name: "Cancel" })
                .first()
                .click()
                .catch(() => page.keyboard.press("Escape"));
        },
    },

    {
        id: "sprint-rollover",
        type: "screenshot",
        file: "sprint-rollover.png",
        title: "Roll over a sprint — carried-over count (Roll over button)",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/view/kanban`);
            await L.settle(page);
            await L.selectSwimlane(page);
            // Self-sufficient: seed the sprints this step needs instead of relying on an
            // earlier one. Roll over needs a *target* — Close moves unfinished issues to the
            // next planned sprint and only falls back to Backlog when there is none, and a
            // Backlog fallback is not what this screenshot is meant to show. So: two open
            // sprints, one to close and one to roll into.
            const open = await ensureOpenSprints(page, 2);
            if (open < 2)
                throw new Error(
                    `need 2 open sprints to roll between, have ${open}`,
                );
            const openTabs = OPEN_SPRINT_TABS;
            // Roll over is disabled until a cycle sprint is selected — select the one we close
            await page
                .locator(openTabs)
                .first()
                .click()
                .catch(() => {});
            await page.waitForTimeout(600);
            const roll = page
                .getByRole("button", { name: /Roll over/i })
                .first();
            await roll.waitFor({ state: "visible", timeout: 10000 });
            if (await roll.isDisabled().catch(() => false))
                throw new Error(
                    "Roll over disabled — need a cycle sprint with tasks selected",
                );
            await roll.click();
            await page.waitForTimeout(1500);
            // The board reloads unscoped after the close, and the closed sprint leaves the
            // strip — so the first still-open tab is the one that received the tasks. Select
            // it to show them with their ⇄ carry-over count badge.
            await L.selectSwimlane(page).catch(() => {});
            await page
                .locator(openTabs)
                .first()
                .click()
                .catch(() => {});
            await page.waitForTimeout(900);
            await L.shootPage(page, "sprint-rollover.png");
        },
    },

    {
        id: "command-palette",
        type: "screenshot",
        file: "command-palette.png",
        title: "Command palette > over a highlighted task (State/Severity)",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/view/table`);
            await L.settle(page);
            await page
                .getByText("Table", { exact: true })
                .first()
                .click()
                .catch(() => {});
            await page.keyboard.press("ArrowDown");
            await page.waitForTimeout(300);
            await page.keyboard.press("ArrowDown");
            await page.waitForTimeout(400);
            await page.keyboard.press("Meta+KeyK");
            await page.waitForTimeout(600);
            await page.keyboard.type(">set");
            await page.waitForTimeout(900);
            await L.shootPage(page, "command-palette.png");
            await page.keyboard.press("Escape");
        },
    },

    {
        id: "tidy-demo-tasks",
        type: "generate",
        title: "Rename placeholder task titles and drop the test tag, so the table reads real",
        run: async ({ page, log }) => {
            const P = await getProject(page);
            const r = await L.api(
                page,
                "GET",
                `/api/private/project/${P}/issue`,
            );
            const issues = Array.isArray(r.data)
                ? r.data
                : (r.data?.items ?? []);
            for (const issue of issues) {
                const title = DEMO_TITLE_FIXES[issue.title];
                if (!title) continue;
                const res = await L.api(
                    page,
                    "PATCH",
                    `/api/private/project/${P}/issue/${issue.idIssuePublic}`,
                    { title },
                );
                if (!res.ok)
                    throw new Error(
                        `renaming #${issue.idIssuePublic} failed: ${res.status}`,
                    );
                log(`#${issue.idIssuePublic}: ${issue.title} → ${title}`);
            }
            const t = await L.api(page, "GET", "/api/private/tag");
            const tags = Array.isArray(t.data) ? t.data : (t.data?.data ?? []);
            const junk = new Set(
                tags
                    .filter((tag) => String(tag.idProject) === String(P))
                    .filter((tag) => DEMO_JUNK_TAGS.includes(tag.name))
                    .map((tag) => tag.idTag),
            );
            for (const issue of issues) {
                const ids = issue.idsTag ?? [];
                if (!ids.some((id) => junk.has(id))) continue;
                const res = await L.api(
                    page,
                    "PATCH",
                    `/api/private/project/${P}/issue/${issue.idIssuePublic}`,
                    { idsTag: ids.filter((id) => !junk.has(id)) },
                );
                if (!res.ok)
                    throw new Error(
                        `untagging #${issue.idIssuePublic} failed: ${res.status}`,
                    );
                log(
                    `#${issue.idIssuePublic}: dropped ${DEMO_JUNK_TAGS.join(", ")}`,
                );
            }
        },
    },
    {
        id: "view-table",
        type: "screenshot",
        file: "view-table.png",
        title: "Issue table view, closed tasks included, oldest first",
        run: async ({ page }) => {
            const P = await getProject(page);
            // The table hides final states and sorts newest first by default; its filter
            // is restored from localStorage, so seed it with no state limit and id ascending.
            const key = `issue-list-filter:${P}:table`;
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/view/table`);
            await page.evaluate(
                ([k, idProject]) =>
                    localStorage.setItem(
                        k,
                        JSON.stringify({
                            idProject,
                            idsState: [],
                            stateUnset: true,
                            idsSeverity: [],
                            severityUnset: true,
                            idsIssueType: [],
                            issueTypeUnset: true,
                            idsAssignedTo: [],
                            assignedToUnset: true,
                            orderColumn: "idIssue",
                            orderDirection: "asc",
                        }),
                    ),
                [key, Number(P)],
            );
            try {
                await L.gotoApp(
                    page,
                    `${L.BASE}/project/${P}/issue/view/table`,
                );
                await L.settle(page);
                await L.shootPage(page, "view-table.png");
            } finally {
                await page.evaluate((k) => localStorage.removeItem(k), key);
            }
        },
    },
    {
        id: "quick-actions",
        type: "screenshot",
        file: "quick-actions.png",
        title: "Quick-actions context menu (right-click a table row)",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/view/table`);
            await L.settle(page);
            const row = page.locator("tbody tr[data-flip-id]").first();
            await row.waitFor({ state: "visible", timeout: 10000 });
            await row.click({ button: "right" });
            await page
                .locator(".qap")
                .waitFor({ state: "visible", timeout: 10000 });
            await page.waitForTimeout(500);
            await L.shootPage(page, "quick-actions.png");
            await page.keyboard.press("Escape");
        },
    },
    {
        id: "view-kanban",
        type: "screenshot",
        file: "view-kanban.png",
        title: "Issue kanban view (Swimlane)",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/view/kanban`);
            await L.settle(page);
            await L.selectSwimlane(page);
            await L.shootPage(page, "view-kanban.png");
        },
    },
    {
        id: "view-calendar",
        type: "screenshot",
        file: "view-calendar.png",
        title: "Issue calendar view (Compact)",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/view/calendar`);
            await L.settle(page);
            await page.getByText("Compact", { exact: true }).first().click();
            await L.settle(page);
            await L.shootPage(page, "view-calendar.png");
        },
    },

    {
        id: "view-gantt",
        type: "screenshot",
        file: "view-gantt.png",
        title: "Gantt (Day + Compact)",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/view/gantt`);
            await L.settle(page);
            await L.selectGanttDayCompact(page);
            await L.settle(page);
            await L.shootPage(page, "view-gantt.png");
        },
    },
    {
        id: "hero",
        type: "screenshot",
        file: "hero.png",
        title: "Hero (task detail, feed at the start of the agent run, first thinking open)",
        run: async ({ page }) => {
            const P = await getProject(page);
            const I = process.env.CAPTURE_HERO_ISSUE || "12";
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/${I}`);
            await L.settle(page);
            // The feed opens at its newest entry; the hero shows how the run starts,
            // with the first thinking block open.
            const feed = page.locator(".feed-scroll");
            await feed.evaluate((el) => (el.scrollTop = 0));
            await page
                .locator('[data-testid="agent-thinking-row"]')
                .first()
                .locator('[data-testid="agent-thinking-toggle"]')
                .click({ timeout: 8000 });
            await page.waitForTimeout(1200);
            await feed.evaluate((el) => (el.scrollTop = 0));
            await page.waitForTimeout(400);
            await L.shootPage(page, "hero.png");
        },
    },

    {
        id: "gantt-reorder",
        type: "video",
        file: "gantt-reorder.webm",
        title: "Drag a subtask before its sibling in the WBS (Day+Compact) — MUTATES order",
        run: async ({ page, cursor, mark }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/view/gantt`);
            await L.settle(page);
            await L.selectGanttDayCompact(page);
            mark();
            await cursor.ensure(page);
            await page.waitForTimeout(400);
            const sched = page.getByText("Scheduled", { exact: true }).first();
            if (await sched.count()) {
                const [sx, sy] = await L.centerOf(sched);
                await cursor.moveTo(page, sx, sy, 25);
                await sched.click();
                await page.waitForTimeout(700);
            }
            const rows = page.locator(".wbs-row");
            await rows.first().waitFor({ state: "visible", timeout: 10000 });
            if ((await rows.count()) < 3)
                throw new Error("need ≥3 scheduled rows");
            // Rows 1 and 2 must be siblings under row 0; dropping above row 0 would move the subtask out of its parent.
            const [srcX, srcY] = await L.centerOf(rows.nth(2));
            const dstBox = await rows.nth(1).boundingBox();
            await cursor.moveTo(page, srcX, srcY, 30);
            await page.waitForTimeout(450);
            await cursor.dragTo(page, srcX, Math.round(dstBox.y + 4), 30, 1200);
            await page.waitForTimeout(900);
            await page.reload({ waitUntil: "networkidle" });
            await L.settle(page);
            await cursor.ensure(page);
            await page
                .getByText("Scheduled", { exact: true })
                .first()
                .click()
                .catch(() => {});
            await page.waitForTimeout(1200);
        },
    },

    {
        id: "command-palette-clip",
        type: "video",
        file: "command-palette.webm",
        title: "Palette flow: Views → nav → severity + assignee → tracker — MUTATES",
        run: async ({ page, cursor, mark }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/view/calendar`);
            await L.settle(page);
            await cursor.ensure(page);
            mark();
            await page.waitForTimeout(700);
            await page.keyboard.press("/");
            await page.waitForTimeout(600);
            await cursor.ensure(page);
            for (const ch of "Bugs") {
                await page.keyboard.type(ch);
                await page.waitForTimeout(150);
            }
            await page.waitForTimeout(1400);
            await page.keyboard.press("Escape");
            await page.waitForTimeout(600);
            await page.keyboard.press("/");
            await page.waitForTimeout(600);
            await cursor.ensure(page);
            for (const ch of "Table") {
                await page.keyboard.type(ch);
                await page.waitForTimeout(130);
            }
            await page.waitForTimeout(700);
            await page.keyboard.press("Enter");
            await L.settle(page);
            await cursor.ensure(page);
            await page
                .getByText("Table", { exact: true })
                .first()
                .click()
                .catch(() => {});
            await page.keyboard.press("ArrowDown");
            await page.waitForTimeout(400);
            await page.keyboard.press("ArrowDown");
            await page.waitForTimeout(700);
            await page.keyboard.press("Meta+KeyK");
            await page.waitForTimeout(500);
            await cursor.ensure(page);
            await page.keyboard.type(">");
            await page.waitForTimeout(300);
            for (const ch of "severity") {
                await page.keyboard.type(ch);
                await page.waitForTimeout(120);
            }
            await page.waitForTimeout(800);
            await page.keyboard.press("Enter");
            await page.waitForTimeout(1000);
            await page.keyboard.press("Meta+KeyK");
            await page.waitForTimeout(500);
            await cursor.ensure(page);
            await page.keyboard.type(">");
            await page.waitForTimeout(300);
            for (const ch of "assign") {
                await page.keyboard.type(ch);
                await page.waitForTimeout(120);
            }
            await page.waitForTimeout(800);
            await page.keyboard.press("Enter");
            await page.waitForTimeout(1200);
            await page.keyboard.press("Meta+KeyK");
            await page.waitForTimeout(500);
            await cursor.ensure(page);
            await page.keyboard.type(">");
            await page.waitForTimeout(300);
            for (const ch of "timer") {
                await page.keyboard.type(ch);
                await page.waitForTimeout(120);
            }
            await page.waitForTimeout(900);
            await page.keyboard.press("Enter");
            await page.waitForTimeout(2500);
            // Off-camera cleanup: the clip ends with the header timer visible, but
            // leaving it running would put a clock in every later screenshot.
            const running = await L.api(page, "GET", "/api/private/tracker");
            const idTracker = running?.data?.idTracker;
            if (idTracker) {
                await L.api(
                    page,
                    "DELETE",
                    `/api/private/tracker/${idTracker}`,
                );
            }
        },
    },

    {
        id: "project-overview",
        type: "screenshot",
        file: "project-overview.png",
        title: "Project overview dashboard",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/view`);
            await L.settle(page);
            await L.shootPage(page, "project-overview.png");
        },
    },
    {
        id: "navigation",
        type: "screenshot",
        file: "navigation.png",
        title: "Left menu expanded over the Board (project part, global part, user)",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/view/kanban`);
            await L.settle(page);
            await L.shootPage(page, "navigation.png");
        },
    },
    {
        id: "navigation-rail",
        type: "screenshot",
        file: "navigation-rail.png",
        title: "Left menu folded into the icon rail, tooltip on the Board icon",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/view/kanban`);
            await L.settle(page);
            const toggle = page.getByTestId("side-menu-toggle");
            await toggle.click();
            try {
                await page.waitForTimeout(600);
                // The toggle keeps focus and with it its own tooltip; only Board's should show.
                await page.evaluate(() => document.activeElement?.blur());
                await page.getByTestId("sidebar-link-kanban").hover();
                await page
                    .locator(".ui-tooltip")
                    .first()
                    .waitFor({ state: "visible", timeout: 5000 });
                await page.waitForTimeout(300);
                await L.shootPage(page, "navigation-rail.png");
            } finally {
                // The browser remembers the rail; unfold it for the steps after this one.
                await page.mouse.move(800, 500);
                await toggle.click();
                await page.waitForTimeout(400);
            }
        },
    },
    {
        id: "mention-picker",
        type: "screenshot",
        file: "mention-picker.png",
        title: "Mention picker autocomplete",
        run: async ({ page }) => {
            const P = await getProject(page);
            const I = await getDemoIssue(page, P);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/${I}`);
            await L.settle(page);
            const composer = page.locator(".feed-editor").first();
            const editor = composer.locator(".editor-input").first();
            await composer.scrollIntoViewIfNeeded();
            await editor.click();
            await editor.type("@r");
            const picker = page.locator(".mention-picker").first();
            await picker.waitFor({ state: "visible", timeout: 6000 });
            await page.waitForTimeout(500);
            const pb = await picker.boundingBox(),
                cb = await composer.boundingBox();
            const x = Math.min(pb.x, cb.x) - 8,
                y = Math.min(pb.y, cb.y) - 8;
            await page.screenshot({
                path: `${L.IMG}/mention-picker.png`,
                clip: {
                    x,
                    y,
                    width: Math.max(pb.x + pb.width, cb.x + cb.width) + 8 - x,
                    height:
                        Math.max(pb.y + pb.height, cb.y + cb.height) + 8 - y,
                },
            });
        },
    },

    {
        id: "mention-chip",
        type: "screenshot",
        file: "mention-chip.png",
        title: "Posted comment with a mention chip — MUTATES",
        run: async ({ page }) => {
            const P = await getProject(page);
            const I = await getDemoIssue(page, P);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/${I}`);
            await L.settle(page);
            const editor = page.locator(".feed-editor .editor-input").first();
            await editor.scrollIntoViewIfNeeded();
            await editor.click();
            await editor.pressSequentially("@Robert", { delay: 12 });
            await page
                .locator(".mention-picker__item")
                .first()
                .waitFor({ state: "visible", timeout: 6000 });
            await page.locator(".mention-picker__item").first().click();
            await editor.pressSequentially(" can you review this one?", {
                delay: 12,
            });
            await page.waitForTimeout(300);
            const item = page
                .locator("app-activity-comment-item")
                .filter({ has: page.locator(".mention-chip") })
                .first();
            await page.keyboard.press("Shift+Enter");
            let ok = await item
                .waitFor({ state: "visible", timeout: 6000 })
                .then(() => true)
                .catch(() => false);
            if (!ok) {
                // fallback: click the Send button
                await page
                    .locator(
                        ".feed-editor .editor-toolbar .text-right ui-button",
                    )
                    .first()
                    .click();
                ok = await item
                    .waitFor({ state: "visible", timeout: 6000 })
                    .then(() => true)
                    .catch(() => false);
            }
            if (!ok)
                throw new Error(
                    "mention comment did not post — feed editor send failed",
                );
            await page.waitForTimeout(600);
            await item.scrollIntoViewIfNeeded();
            await page.waitForTimeout(300);
            await item.screenshot({ path: `${L.IMG}/mention-chip.png` });
        },
    },

    {
        id: "message-threads",
        type: "screenshot",
        file: "message-threads.png",
        title: "Inline anchored reply threads on a task comment — MUTATES",
        run: async ({ page, log }) => {
            const P = await getProject(page);
            const title = "URL Parser & Query Builder";
            const list = await L.api(
                page,
                "GET",
                `/api/private/project/${P}/issue`,
            );
            const issues = Array.isArray(list.data)
                ? list.data
                : (list.data?.items ?? list.data?.data ?? []);
            let issue = issues.find((x) => x.title === title);
            if (!issue) {
                const created = await L.api(
                    page,
                    "POST",
                    `/api/private/project/${P}/issue`,
                    {
                        title,
                        description:
                            "Add a URL parser and query-string builder to DevToolbox so developers can inspect, edit, and copy query parameters without manual percent-encoding.",
                        estimated: 4,
                    },
                );
                if (!created.ok)
                    throw new Error(
                        `create issue failed: ${created.status} ${JSON.stringify(created.data)}`,
                    );
                issue = created.data;
                log(`created issue #${issue.idIssuePublic ?? issue.idIssue}: ${title}`);
            }
            const issueId = issue.idIssue ?? issue.id;
            const issuePublicId = issue.idIssuePublic ?? issue.publicId ?? issueId;
            const existing = await L.api(
                page,
                "GET",
                `/api/private/message?idRecipient=${issueId}&idMessageRecipientType=4`,
            );
            const msgs = Array.isArray(existing.data) ? existing.data : [];
            if (msgs.length === 0) {
                const parentBody = [
                    "Proposed behavior for the **URL Parser & Query Builder** tool:",
                    "",
                    "- Parse any pasted URL into protocol, host, port, path, hash, and an editable key/value table of query parameters.",
                    "- Decode values with `URLSearchParams` so `+` becomes a space, and re-encode live as the user edits any row.",
                    "- Keep a **Copy URL** button in the header and show a subtle warning when duplicate query keys are present.",
                ].join("\n");
                const parentRes = await L.api(
                    page,
                    "POST",
                    "/api/private/message",
                    {
                        idRecipient: issueId,
                        idMessageRecipientType: 4,
                        message: parentBody,
                    },
                );
                if (!parentRes.ok)
                    throw new Error(
                        `post parent failed: ${parentRes.status}`,
                    );
                const idParent = parentRes.data.idMessage;

                // Robert Stark starts thread 1
                await L.loginAs(page, PEOPLE[1].email, PEOPLE[1].password);
                const t1Root = await L.api(
                    page,
                    "POST",
                    "/api/private/message",
                    {
                        idRecipient: issueId,
                        idMessageRecipientType: 4,
                        message:
                            "Watch out for OAuth callback URLs — some providers expect `%20` instead of `+` when re-encoding.",
                        idParentMessage: idParent,
                        anchorLineStart: 4,
                        anchorLineEnd: 4,
                        anchorQuote:
                            "Decode values with URLSearchParams so + becomes a space",
                    },
                );
                if (!t1Root.ok)
                    throw new Error(
                        `post thread 1 root failed: ${t1Root.status}`,
                    );

                // John Snow replies in thread 1 and marks the issue read
                await L.loginAs(page, ADMIN.email, ADMIN.password);
                const t1Reply = await L.api(
                    page,
                    "POST",
                    "/api/private/message",
                    {
                        idRecipient: issueId,
                        idMessageRecipientType: 4,
                        message:
                            "Good catch — let's encode spaces as `%20` on output and still accept both on input.",
                        idThreadMessage: t1Root.data.idMessage,
                    },
                );
                if (!t1Reply.ok)
                    throw new Error(
                        `post thread 1 reply failed: ${t1Reply.status}`,
                    );
                await L.api(page, "POST", "/api/private/message/read", {
                    idRecipient: issueId,
                    idMessageRecipientType: 4,
                });

                // Robert Baratheon starts thread 2 (shows as 1 new for John Snow)
                await L.loginAs(page, PEOPLE[0].email, PEOPLE[0].password);
                const t2Root = await L.api(
                    page,
                    "POST",
                    "/api/private/message",
                    {
                        idRecipient: issueId,
                        idMessageRecipientType: 4,
                        message:
                            "Duplicate keys are valid in REST filters like `?tag=a&tag=b` — let's allow editing them instead of warning.",
                        idParentMessage: idParent,
                        anchorLineStart: 5,
                        anchorLineEnd: 5,
                        anchorQuote: "when duplicate query keys are present",
                    },
                );
                if (!t2Root.ok)
                    throw new Error(
                        `post thread 2 root failed: ${t2Root.status}`,
                    );

                await L.loginAs(page, ADMIN.email, ADMIN.password);
            }

            await L.gotoApp(
                page,
                `${L.BASE}/project/${P}/issue/${issuePublicId}`,
            );
            await L.settle(page);

            const comment = page.locator("app-activity-comment-item").first();
            await comment.waitFor({ state: "visible", timeout: 10000 });
            // Expand the first thread (2 replies) while keeping the second collapsed (1 new)
            const firstToggle = comment
                .locator("app-anchor-thread .thread-toggle")
                .first();
            await firstToggle.waitFor({ state: "visible", timeout: 10000 });
            await firstToggle.click();
            await page.waitForTimeout(600);
            await comment.scrollIntoViewIfNeeded();
            await page.waitForTimeout(400);
            await comment.screenshot({
                path: `${L.IMG}/message-threads.png`,
            });
        },
    },

    {
        id: "participants-panel",
        type: "screenshot",
        file: "participants-panel.png",
        title: "Participants card (assign + comment → 2 people) — MUTATES",
        run: async ({ page }) => {
            const P = await getProject(page);
            const I = await getDemoIssue(page, P);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/${I}`);
            await L.settle(page);
            await page.locator("app-user-dropdown").first().click();
            await page.waitForTimeout(500);
            await page
                .getByText("Robert Stark", { exact: true })
                .first()
                .click()
                .catch(() => {});
            await page.waitForTimeout(900);
            // post a comment so the author (John) becomes the 2nd participant
            const COMMENT =
                "Taking a look — pairing with Robert Stark on this.";
            const editor = page.locator(".feed-editor .editor-input").first();
            await editor.scrollIntoViewIfNeeded();
            await editor.click();
            await editor.pressSequentially(COMMENT, { delay: 12 });
            await page.waitForTimeout(400);
            const posted = page
                .locator("app-activity-comment-item")
                .filter({ hasText: "pairing with Robert Stark" })
                .first();
            await page.keyboard.press("Shift+Enter");
            let ok = await posted
                .waitFor({ state: "visible", timeout: 6000 })
                .then(() => true)
                .catch(() => false);
            if (!ok) {
                // fallback: click the Send button in the feed editor toolbar
                await editor.click();
                await editor.pressSequentially(COMMENT, { delay: 12 });
                await page.waitForTimeout(300);
                await page
                    .locator(
                        ".feed-editor .editor-toolbar .text-right ui-button",
                    )
                    .first()
                    .click();
                ok = await posted
                    .waitFor({ state: "visible", timeout: 6000 })
                    .then(() => true)
                    .catch(() => false);
            }
            if (!ok)
                throw new Error(
                    "comment did not post — feed editor send failed (only the assignee would show as participant)",
                );
            await page.waitForTimeout(900);
            const root = page
                .locator("app-issue-participants .participants-panel")
                .first();
            await root.waitFor({ state: "visible", timeout: 8000 });
            if (
                await page
                    .locator(
                        "app-issue-participants .participants-panel--collapsed",
                    )
                    .count()
            ) {
                await page
                    .locator(
                        "app-issue-participants .participants-panel__header",
                    )
                    .first()
                    .click();
                await page.waitForTimeout(600);
            }
            await root.scrollIntoViewIfNeeded();
            await page.waitForTimeout(400);
            await root.screenshot({ path: `${L.IMG}/participants-panel.png` });
        },
    },

    {
        id: "tracker",
        type: "screenshot",
        file: "tracker.png",
        title: "Feed → Time chip: two users' tracked time — MUTATES",
        run: async ({ page }) => {
            const P = await getProject(page);
            const I = await getDemoIssue(page, P);
            const logTime = async (value, note) => {
                await L.gotoApp(page, `${L.BASE}/project/${P}/issue/${I}`);
                await L.settle(page);
                const input = page
                    .locator(
                        'app-tracker input[uiInput], app-tracker input[type="text"]',
                    )
                    .first();
                await input.scrollIntoViewIfNeeded();
                await input.click();
                await input.fill(value);
                await input.press("Enter").catch(() => {});
                await page
                    .locator("app-tracker")
                    .first()
                    .locator("button")
                    .first()
                    .click()
                    .catch(() => {});
                await page.waitForTimeout(1200);
                const entry = page.locator("app-activity-time-item").last();
                await entry
                    .locator(".note-prompt")
                    .click({ timeout: 8000 })
                    .catch(() => {});
                await page.waitForTimeout(400);
                await entry
                    .locator('[data-testid="track-edit-note"]')
                    .fill(note, { timeout: 8000 })
                    .catch(() => {});
                await entry
                    .locator('[data-testid="track-edit-save"]')
                    .click({ timeout: 8000 })
                    .catch(() => {});
                await page.waitForTimeout(1000);
            };
            await logTime(
                "45m",
                "Reproduced the issue locally and mapped out the fix",
            );
            await L.loginAs(page, PEOPLE[1].email, PEOPLE[1].password);
            await logTime(
                "1h 15m",
                "Implemented the change and covered it with tests",
            );
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/${I}`);
            await L.settle(page);
            const feed = page.locator("app-issue-activity-feed").first();
            await feed
                .locator(".feed-header .chip")
                .filter({ hasText: "Time" })
                .first()
                .click();
            await page.waitForTimeout(800);
            await feed.scrollIntoViewIfNeeded();
            await page.waitForTimeout(400);
            await feed.screenshot({ path: `${L.IMG}/tracker.png` });
            await L.loginAs(page, ADMIN.email, ADMIN.password);
        },
    },

    // shot LAST of the detail-page group so the feed already shows comments + tracked time
    {
        id: "issue-detail",
        type: "screenshot",
        file: "issue-detail.png",
        title: "Issue detail (feed filled: comments + time)",
        run: async ({ page }) => {
            const P = await getProject(page);
            const I = await getDemoIssue(page, P);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/${I}`);
            await L.settle(page);
            await L.shootPage(page, "issue-detail.png");
        },
    },

    {
        id: "project-members",
        type: "screenshot",
        file: "project-members.png",
        title: "Project settings → members (users + teams)",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/settings`);
            await L.settle(page);
            const comp = page.locator("app-project-members").first();
            await comp.waitFor({ state: "visible", timeout: 15000 });
            await comp.scrollIntoViewIfNeeded();
            await page.waitForTimeout(500);
            await comp.screenshot({ path: `${L.IMG}/project-members.png` });
        },
    },

    {
        id: "git-integration-settings",
        type: "screenshot",
        file: "git-integration-settings.png",
        title: "Project settings → git integrations (list)",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/settings`);
            const t = page.getByText(/git/i).first();
            await t.waitFor({ state: "visible", timeout: 15000 });
            await t.click();
            await L.settle(page);
            await L.shootPage(page, "git-integration-settings.png");
        },
    },

    {
        id: "git-integration-form",
        type: "screenshot",
        file: "git-integration-form.png",
        title: "Git integration create form (filled, cancelled)",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/settings`);
            await L.settle(page);
            const b = page
                .getByRole("button", { name: "New integration" })
                .first();
            await b.waitFor({ state: "visible", timeout: 15000 });
            await b.scrollIntoViewIfNeeded();
            await b.click();
            const d = page.locator(".ui-dialog").first();
            await d.waitFor({ state: "visible", timeout: 8000 });
            await page.fill("#gi-name", "DevToolbox · GitHub");
            await page.fill("#gi-base-url", "https://github.com");
            await page.fill("#gi-repo-path", "acme/devtoolbox");
            await page.fill(
                "#gi-token",
                "ghp_exampleTokenNotReal0000000000000000",
            );
            await page.waitForTimeout(500);
            await L.shootPage(page, "git-integration-form.png");
            await page
                .getByRole("button", { name: "Cancel" })
                .first()
                .click()
                .catch(() => page.keyboard.press("Escape"));
        },
    },

    // ── D · Agent run ──
    {
        id: "agent-run",
        type: "manual",
        title: 'Drive an agent run to "wait for merge" (pr_open)',
        instructions:
            "In YOUR browser: assign an issue to a bot, approve the gated stages, let it reach pr_open.\nThen enter that issue's public id below (it feeds the agent screenshots).",
        run: async () => {
            const id = await L.promptLine("   run issue public id → ");
            if (id) state.runIssue = L.parseIssueRef(id);
        },
    },

    {
        id: "stage-brainstorming",
        type: "screenshot",
        file: "stage-brainstorming.png",
        title: "Brainstorming stage comment",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(
                page,
                `${L.BASE}/project/${P}/issue/${state.runIssue}`,
            );
            await L.settle(page);
            let el = page
                .locator(".comment-card.kind-brainstorming-complete")
                .first();
            if (!(await el.count()))
                el = page
                    .locator(".comment-card.kind-brainstorming-question")
                    .first();
            await el.waitFor({ state: "visible", timeout: 12000 });
            await el.scrollIntoViewIfNeeded();
            await page.waitForTimeout(400);
            await el.screenshot({ path: `${L.IMG}/stage-brainstorming.png` });
        },
    },
    {
        id: "stage-design",
        type: "screenshot",
        file: "stage-design.png",
        title: "Design stage comment",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(
                page,
                `${L.BASE}/project/${P}/issue/${state.runIssue}`,
            );
            await L.settle(page);
            await L.shootCommentTop(
                page,
                ".comment-card.kind-design",
                "stage-design.png",
            );
        },
    },
    {
        id: "stage-plan",
        type: "screenshot",
        file: "stage-plan.png",
        title: "Implementation plan stage comment",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(
                page,
                `${L.BASE}/project/${P}/issue/${state.runIssue}`,
            );
            await L.settle(page);
            await L.shootCommentTop(
                page,
                ".comment-card.kind-implementation-plan",
                "stage-plan.png",
            );
        },
    },
    {
        id: "message-mockup",
        type: "screenshot",
        file: "message-mockup.png",
        title: "Design comment mockup cards (one selected) + surroundings",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(
                page,
                `${L.BASE}/project/${P}/issue/${state.runIssue}`,
            );
            await L.settle(page);
            // target the design comment that ACTUALLY carries mockups (a run can have
            // several design comments; only one holds the cards). The mockup cards are
            // small collapsed buttons at the very bottom of a long comment, so shoot the
            // tail — both mockups + a slice of design context — not the whole prose.
            await L.shootCommentMockups(
                page,
                ".comment-card.kind-design:has(app-mockup-card)",
                "message-mockup.png",
            );
        },
    },
    {
        id: "stage-mockup-preview",
        type: "screenshot",
        file: "stage-mockup-preview.png",
        title: "Opened sandboxed mockup preview",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(
                page,
                `${L.BASE}/project/${P}/issue/${state.runIssue}`,
            );
            await L.settle(page);
            const card = page.locator(".mockup-card").first();
            await card.waitFor({ state: "visible", timeout: 12000 });
            await card.scrollIntoViewIfNeeded();
            await card.click();
            const modal = page
                .locator(".ui-dialog")
                .filter({ has: page.locator(".mockup-frame-wrap") })
                .first();
            await modal.waitFor({ state: "visible", timeout: 8000 });
            await page.waitForTimeout(1200);
            await L.shootPage(page, "stage-mockup-preview.png");
            await page.keyboard.press("Escape");
        },
    },
    {
        id: "run-pr",
        type: "screenshot",
        file: "run-pr.png",
        title: "PR-pushed comment with the PR link",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(
                page,
                `${L.BASE}/project/${P}/issue/${state.runIssue}`,
            );
            await L.settle(page);
            await L.shootElement(
                page,
                ".comment-card.kind-pull-request-pushed",
                "run-pr.png",
            );
        },
    },
    {
        id: "run-card",
        type: "screenshot",
        file: "run-card.png",
        title: "Agent run card (stage timeline + phase badge)",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/1`);
            await L.settle(page);
            const card = page.locator(".agent-run-card").first();
            await card.waitFor({ state: "visible", timeout: 12000 });
            if (
                !(await card
                    .evaluate((el) => el.classList.contains("is-open"))
                    .catch(() => true))
            ) {
                await card
                    .locator(".card-summary")
                    .first()
                    .click()
                    .catch(() => {});
                await page.waitForTimeout(600);
            }
            await card.scrollIntoViewIfNeeded();
            await page.waitForTimeout(400);
            await card.screenshot({ path: `${L.IMG}/run-card.png` });
        },
    },
    {
        id: "mr-diff",
        type: "screenshot",
        file: "mr-diff.png",
        title: "Change request panel diffs (wait-for-merge)",
        run: async ({ page }) => {
            const P = await getProject(page);
            if (!state.runIssue)
                throw new Error(
                    "no run issue set — run the `agent-run` step first (enter the pr_open issue id) or set CAPTURE_RUN_ISSUE",
                );
            await L.gotoApp(
                page,
                `${L.BASE}/project/${P}/issue/${state.runIssue}`,
            );
            await L.settle(page);
            // the pr-panel renders for EVERY saved issue; if it's missing the issue didn't
            // load (bad/blank runIssue → isNewIssue) — surface that instead of a bare timeout.
            const info = page.locator("app-issue-info").first();
            await info
                .waitFor({ state: "visible", timeout: 12000 })
                .catch(() => {
                    throw new Error(
                        `issue ${state.runIssue} did not load — check the run issue id`,
                    );
                });
            // scope to app-issue-info — the participants panel ALSO uses `.pr-panel`, so
            // an unscoped selector grabs the wrong panel. This is the MR/change-request panel.
            const panel = page.locator("app-issue-info .pr-panel").first();
            await panel.waitFor({ state: "visible", timeout: 12000 });
            if (
                await page
                    .locator("app-issue-info .pr-panel--collapsed")
                    .count()
            ) {
                await page
                    .locator("app-issue-info .pr-panel__header")
                    .first()
                    .click();
                await page.waitForTimeout(600);
            }
            // the diff-viewer has NO vertical cap (only overflow-x), so the panel body grows
            // to the FULL diff height — a raw element screenshot is then a giant ribbon where
            // the header is a sliver. Clamp the body to a bounded, scrollable window so the
            // whole panel (header + a readable diff slice) shoots at normal size.
            await page.evaluate(() => {
                const body = document.querySelector(
                    "app-issue-info .pr-panel__body",
                );
                if (body) {
                    body.style.maxHeight = "520px";
                    body.style.overflowY = "auto";
                }
            });
            await page.waitForTimeout(300);
            await L.shootElement(
                page,
                "app-issue-info .pr-panel",
                "mr-diff.png",
            );
        },
    },

    {
        id: "videos-manual",
        type: "manual",
        title: "Record the remaining clips with Kap",
        instructions:
            "These need live recording (Kap → export .webm into site/assets/img/):\n  • agent-workflow.webm — the whole run\n  • relation-drag.webm — Gantt connection-handle drag + cascade",
    },

    // ── H · Read-only additions — these never write data ──
    {
        id: "admin-skills",
        type: "screenshot",
        file: "admin-skills.png",
        title: "Admin → agent skills catalogue (first skill opened)",
        run: async ({ page }) => {
            await L.gotoApp(page, `${L.BASE}/admin/skills`);
            await L.settle(page);
            await page
                .locator('[data-testid="skill-row"]')
                .first()
                .click({ timeout: 10000 });
            await page
                .locator('[data-testid="skill-editor"]')
                .waitFor({ state: "visible", timeout: 10000 });
            await page.waitForTimeout(600);
            await L.shootPage(page, "admin-skills.png");
        },
    },
    {
        id: "admin-settings",
        type: "screenshot",
        file: "admin-settings.png",
        title: "Admin → settings (thinking, KB limit, agent defaults per stage)",
        run: async ({ page }) => {
            await page.setViewportSize({ width: L.VW, height: 1500 });
            try {
                await L.gotoApp(page, `${L.BASE}/admin/settings/agents`);
                await L.settle(page);
                await L.shootPage(page, "admin-settings.png");
            } finally {
                await page.setViewportSize({ width: L.VW, height: L.VH });
            }
        },
    },
    {
        id: "project-agent-skills",
        type: "screenshot",
        file: "project-agent-skills.png",
        title: "Project settings → agent skill × stage matrix",
        run: async ({ page }) => {
            await openProjectSettings(page, "app-agent-skill-matrix");
            await L.shootElement(
                page,
                "app-agent-skill-matrix",
                "project-agent-skills.png",
            );
        },
    },
    {
        id: "workflow-state-map",
        type: "screenshot",
        file: "workflow-state-map.png",
        title: "Project settings → workflow event → state map",
        run: async ({ page }) => {
            const panel = ".panel:has(app-workflow-event-state-map)";
            await openProjectSettings(page, panel);
            await L.shootElement(page, panel, "workflow-state-map.png");
        },
    },
    {
        id: "project-task-types",
        type: "screenshot",
        file: "project-task-types.png",
        title: "Project settings → task types",
        run: async ({ page }) => {
            const panel = ".panel:has(app-project-issue-type)";
            await openProjectSettings(page, panel);
            await L.shootElement(page, panel, "project-task-types.png");
        },
    },
    {
        id: "api-keys",
        type: "screenshot",
        file: "api-keys.png",
        title: "User settings → API keys list",
        run: async ({ page }) => {
            await L.gotoApp(page, `${L.BASE}/user/settings`);
            await L.settle(page);
            await L.shootElement(page, "app-user-api-keys", "api-keys.png");
        },
    },
    {
        id: "saved-views-menu",
        type: "screenshot",
        file: "saved-views-menu.png",
        title: "Saved views menu (expanded over the task list)",
        run: async ({ page }) => {
            await openIssueList(page);
            await page
                .locator("app-saved-view-menu button")
                .first()
                .click({ timeout: 10000 });
            await page
                .locator(".sv-panel")
                .first()
                .waitFor({ state: "visible", timeout: 10000 });
            await page.waitForTimeout(600);
            await L.shootPage(page, "saved-views-menu.png");
            await page.keyboard.press("Escape");
        },
    },
    {
        id: "saved-views-dialog",
        type: "screenshot",
        file: "saved-views-dialog.png",
        title: "Saved views → save-current dialog (opened, cancelled)",
        run: async ({ page }) => {
            await openIssueList(page);
            await page
                .locator("app-saved-view-menu button")
                .first()
                .click({ timeout: 10000 });
            await page
                .locator(".sv-panel")
                .first()
                .waitFor({ state: "visible", timeout: 10000 });
            await page
                .locator(".sv-footer .sv-apply")
                .first()
                .click({ timeout: 10000 });
            await page
                .locator("#sv-name")
                .waitFor({ state: "visible", timeout: 10000 });
            await page.waitForTimeout(600);
            await L.shootPage(page, "saved-views-dialog.png");
            await page.keyboard.press("Escape");
            await page.waitForTimeout(300);
            await page.keyboard.press("Escape");
        },
    },
    {
        id: "sprint-health-strip",
        type: "screenshot",
        file: "sprint-health-strip.png",
        title: "Sprint health strip above the board",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/view/kanban`);
            await L.settle(page);
            await L.shootElement(
                page,
                '[data-testid="sprint-health-strip"]',
                "sprint-health-strip.png",
            );
        },
    },
    {
        id: "thinking-collapsed",
        type: "screenshot",
        file: "thinking-collapsed.png",
        title: "Thinking row collapsed under a stage comment — ASKS for issue id",
        run: async ({ page }) => {
            await openShotIssue(page);
            await L.shootElement(
                page,
                '[data-testid="agent-thinking-row"]',
                "thinking-collapsed.png",
            );
        },
    },
    {
        id: "thinking-expanded",
        type: "screenshot",
        file: "thinking-expanded.png",
        title: "Thinking row expanded (reasoning text) — ASKS for issue id",
        run: async ({ page }) => {
            await openShotIssue(page);
            const row = page
                .locator('[data-testid="agent-thinking-row"]')
                .first();
            await row.waitFor({ state: "visible", timeout: 12000 });
            await row
                .locator('[data-testid="agent-thinking-toggle"]')
                .click({ timeout: 8000 });
            await page.waitForTimeout(1200);
            await L.shootElementCapped(
                page,
                '[data-testid="agent-thinking-row"]',
                "thinking-expanded.png",
            );
        },
    },
    {
        id: "assignee-skills-dock",
        type: "screenshot",
        file: "assignee-skills-dock.png",
        title: "Assignee dropdown → agent skills dock — ASKS for issue id",
        run: async ({ page }) => {
            await openShotIssue(page);
            await page
                .locator("app-user-dropdown")
                .first()
                .click({ timeout: 10000 });
            await page.waitForTimeout(900);
            // The row actions are display:none until the option is hovered.
            const agentRow = page
                .locator(".ui-select-panel__option")
                .filter({
                    has: page.locator('[data-testid="agent-skills-action"]'),
                })
                .first();
            await agentRow.hover({ timeout: 10000 });
            await page.waitForTimeout(300);
            await agentRow
                .locator('[data-testid="agent-skills-action"]')
                .click({ timeout: 10000 });
            await page
                .locator('[data-testid="agent-dock-skills"]')
                .waitFor({ state: "visible", timeout: 10000 });
            await page.waitForTimeout(600);
            await L.shootPage(page, "assignee-skills-dock.png");
            await page.keyboard.press("Escape");
        },
    },
    {
        id: "emoji-picker",
        type: "screenshot",
        file: "emoji-picker.png",
        title: "Emoji picker open in the comment composer — ASKS for issue id",
        run: async ({ page }) => {
            await openShotIssue(page);
            await page
                .locator(".emoji-picker ui-button")
                .first()
                .click({ timeout: 10000 });
            await page
                .locator(".emoji-picker__grid")
                .waitFor({ state: "visible", timeout: 8000 });
            // Leaving the pointer on the toggle keeps its tooltip open in the shot.
            await page.mouse.move(10, 10);
            await page.waitForTimeout(700);
            await L.shootPage(page, "emoji-picker.png");
            await page.keyboard.press("Escape");
        },
    },
    {
        id: "pr-link-picker",
        type: "screenshot",
        file: "pr-link-picker.png",
        title: "Manual PR link picker (opened, cancelled) — ASKS for issue id",
        run: async ({ page }) => {
            await openShotIssue(page);
            await page
                .locator(".pr-panel__actions ui-button")
                .first()
                .click({ timeout: 10000 });
            await page
                .locator("#mr-id")
                .waitFor({ state: "visible", timeout: 10000 });
            await page.waitForTimeout(600);
            await L.shootPage(page, "pr-link-picker.png");
            await page.keyboard.press("Escape");
        },
    },
    {
        id: "running-timer",
        type: "screenshot",
        file: "running-timer.png",
        title: "Side-menu timer + details panel with the day chart — MUTATES, ASKS for issue id",
        run: async ({ page }) => {
            await openShotIssue(page);
            await page
                .locator("app-tracker")
                .first()
                .getByRole("button", { name: "Start tracking this issue" })
                .click({ timeout: 10000 });
            await page.waitForTimeout(1500);
            await page
                .locator('[data-testid="tracker-control-clock"]')
                .click({ timeout: 10000 });
            await page
                .locator(".tracker-panel")
                .waitFor({ state: "visible", timeout: 10000 });
            await page.waitForTimeout(600);
            await L.shootPage(page, "running-timer.png");
            // Discard only deletes the issues.tracker row — it files no time entry.
            await page
                .locator('[data-testid="tracker-discard"]')
                .click({ timeout: 10000 })
                .catch(() => {});
            await page.waitForTimeout(800);
        },
    },
    {
        id: "timer-switch",
        type: "screenshot",
        file: "timer-switch.png",
        title: "Switch dialog when starting a second timer — MUTATES, ASKS for issue id",
        run: async ({ page }) => {
            const { P, I } = await openShotIssue(page);
            const startHere = (scope) =>
                scope.getByRole("button", {
                    name: "Start tracking this issue",
                });
            await startHere(page.locator("app-tracker").first()).click({
                timeout: 10000,
            });
            await page.waitForTimeout(1500);
            const other = await getOtherIssue(page, P, I);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/${other}`);
            await L.settle(page);
            await startHere(page.locator("app-tracker").first()).click({
                timeout: 10000,
            });
            await page
                .locator('[data-testid="tracker-switch-dialog"]')
                .waitFor({ state: "visible", timeout: 10000 });
            await page.waitForTimeout(600);
            await L.shootPage(page, "timer-switch.png");
            await page
                .locator('[data-testid="tracker-switch-cancel"]')
                .click({ timeout: 10000 })
                .catch(() => {});
            await page.waitForTimeout(600);
            // Cancel leaves the first timer running — discard it, don't submit it.
            await page
                .locator('[data-testid="tracker-control-clock"]')
                .click({ timeout: 10000 })
                .catch(() => {});
            await page.waitForTimeout(600);
            await page
                .locator('[data-testid="tracker-discard"]')
                .click({ timeout: 10000 })
                .catch(() => {});
            await page.waitForTimeout(800);
        },
    },
    // ── I · agent-workflow.webm, recorded as segments and concatenated ──
    {
        id: "run-clip-assign",
        type: "video",
        file: "run-clip-1-assign.webm",
        title: `Agent clip 1/5: assign ${RUN_AGENT} through the skills dock — MUTATES`,
        run: async ({ page, cursor, mark }) => {
            const P = await getProject(page);
            const I = await getRunVideoIssue(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/${I}`);
            await L.settle(page);
            await cursor.ensure(page);
            mark();
            await page.waitForTimeout(800);
            await cursorClick(
                page,
                cursor,
                page.locator("app-user-dropdown").first(),
            );
            await page.waitForTimeout(900);
            const agentRow = page
                .locator(".ui-select-panel__option")
                .filter({
                    has: page.locator('[data-testid="agent-skills-action"]'),
                })
                .filter({ hasText: RUN_AGENT })
                .first();
            await cursorMoveTo(page, cursor, agentRow);
            await agentRow.hover({ timeout: 10000 });
            await page.waitForTimeout(500);
            await cursorClick(
                page,
                cursor,
                agentRow.locator('[data-testid="agent-skills-action"]'),
            );
            await page.waitForTimeout(1800);
            await cursorClick(
                page,
                cursor,
                page.locator('[data-testid="agent-dock-assign"]').first(),
            );
            await L.settle(page);
            await cursor.ensure(page);
            const card = await setRunCardOpen(page, cursor, true);
            await card.scrollIntoViewIfNeeded();
            await page.waitForTimeout(3500);
            await setRunCardOpen(page, cursor, false);
            await page.waitForTimeout(800);
            await watchFeed(page, 16000);
        },
    },
    {
        id: "agent-feedback-bar",
        type: "screenshot",
        file: "agent-feedback-bar.png",
        title: "Feedback bar above the editor with one unsent comment (run-video issue) — MUTATES",
        run: async ({ page }) => {
            const P = await getProject(page);
            const I = await getRunVideoIssue(page);
            await waitRunPhase(page, P, I, ["awaiting_approval"]);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/${I}`);
            await L.settle(page);
            await feedToBottom(page);
            await page
                .locator(
                    "app-issue-activity-feed .feed-editor app-message-editor .editor-input",
                )
                .first()
                .click();
            await page.keyboard.type(
                "Keep the tool list searchable from the keyboard.",
            );
            await page
                .locator(
                    'app-issue-activity-feed .feed-editor [data-testid="message-editor-send"]',
                )
                .first()
                .click();
            await page
                .locator('[data-testid="agent-feedback-send"]')
                .waitFor({ state: "visible", timeout: 10000 });
            await page.waitForTimeout(800);
            await feedToBottom(page);
            // Keep the send button's shortcut tooltip out of the shot.
            await page.mouse.move(5, 5);
            await page.waitForTimeout(400);
            // The bar and the editor, with the comment it counts just above them.
            const box = await page
                .locator("app-issue-activity-feed .feed-editor")
                .first()
                .boundingBox();
            if (!box) throw new Error("no feed editor");
            const above = 220;
            const y = Math.max(0, box.y - above);
            await page.screenshot({
                path: `${L.IMG}/agent-feedback-bar.png`,
                clip: {
                    x: box.x,
                    y,
                    width: box.width,
                    height: box.y + box.height - y,
                },
            });
        },
    },
    {
        id: "run-clip-revise",
        type: "video",
        file: "run-clip-2-revise.webm",
        title: "Agent clip 2/5: read the design, comment, send it to the agent, agent redoes the stage — MUTATES",
        run: async ({ page, cursor, mark }) => {
            const P = await getProject(page);
            const I = await getRunVideoIssue(page);
            await waitRunPhase(page, P, I, ["awaiting_approval"]);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/${I}`);
            await L.settle(page);
            await cursor.ensure(page);
            await setRunCardOpen(page, cursor, false);
            await feedToBottom(page);
            mark();
            await page.waitForTimeout(2800);
            await cursorClick(
                page,
                cursor,
                page.locator('[data-testid="agent-thinking-toggle"]').last(),
            );
            await page.waitForTimeout(3000);
            await feedToBottom(page);
            await page.waitForTimeout(800);
            await cursorClick(
                page,
                cursor,
                page.locator("app-message-editor .editor-input").last(),
            );
            for (const ch of "Cover invalid input and UTF-8 round-trips too.") {
                await page.keyboard.type(ch);
                await page.waitForTimeout(40);
            }
            await page.waitForTimeout(900);
            await cursorClick(
                page,
                cursor,
                page
                    .locator(
                        'app-issue-activity-feed .feed-editor [data-testid="message-editor-send"]',
                    )
                    .first(),
            );
            await page.waitForTimeout(1500);
            // A comment starts nothing; the bar above the editor sends every unsent one.
            await cursorClick(
                page,
                cursor,
                page.locator('[data-testid="agent-feedback-send"]'),
            );
            await page.waitForTimeout(1200);
            await watchFeed(page, 5000);
            // Leave only once the revision is provably under way, so the next
            // segment cannot approve the design the comment was meant to replace.
            await waitRunPhase(page, P, I, ["queued", "in_progress"], 60000);
        },
    },
    {
        id: "run-clip-approve-design",
        type: "video",
        file: "run-clip-3-approve-design.webm",
        title: "Agent clip 3/5: approve the revised design — MUTATES",
        run: async ({ page, cursor, mark }) => {
            const P = await getProject(page);
            const I = await getRunVideoIssue(page);
            await waitRunPhase(page, P, I, ["queued", "in_progress"], 120000);
            await waitRunPhase(page, P, I, ["awaiting_approval"]);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/${I}`);
            await L.settle(page);
            await cursor.ensure(page);
            await setRunCardOpen(page, cursor, false);
            await feedToBottom(page);
            mark();
            await page.waitForTimeout(2500);
            await cursorClick(
                page,
                cursor,
                page.locator('[data-testid="agent-feedback-approve"]'),
                15000,
            );
            await page.waitForTimeout(1200);
            await watchFeed(page, 5000);
        },
    },
    {
        id: "run-clip-approve-plan",
        type: "video",
        file: "run-clip-4-approve-plan.webm",
        title: "Agent clip 4/5: approve the implementation plan — MUTATES",
        run: async ({ page, cursor, mark }) => {
            const P = await getProject(page);
            const I = await getRunVideoIssue(page);
            await waitRunPhase(page, P, I, ["queued", "in_progress"], 120000);
            await waitRunPhase(page, P, I, ["awaiting_approval"]);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/${I}`);
            await L.settle(page);
            await cursor.ensure(page);
            await setRunCardOpen(page, cursor, false);
            await feedToBottom(page);
            mark();
            await page.waitForTimeout(3000);
            await cursorClick(
                page,
                cursor,
                page.locator('[data-testid="agent-feedback-approve"]'),
                15000,
            );
            await page.waitForTimeout(1200);
            await watchFeed(page, 5000);
        },
    },
    {
        id: "run-clip-pr",
        type: "video",
        file: "run-clip-5-pr.webm",
        title: "Agent clip 5/5: the pull request with the pushed diff",
        run: async ({ page, cursor, mark }) => {
            const P = await getProject(page);
            const I = await getRunVideoIssue(page);
            await waitRunPhase(page, P, I, ["pr_open"]);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/${I}`);
            await L.settle(page);
            await cursor.ensure(page);
            await setRunCardOpen(page, cursor, false);
            mark();
            await page.waitForTimeout(1500);
            const splitter = page
                .locator('[data-testid="split-pane-splitter"]')
                .first();
            await cursorMoveTo(page, cursor, splitter);
            await splitter.hover({ timeout: 10000 });
            await page.waitForTimeout(500);
            await cursorClick(
                page,
                cursor,
                page.locator('[data-testid="split-pane-collapse-end"]').first(),
            );
            await page.waitForTimeout(1500);
            const prHeader = page.locator(".pr-panel__header").first();
            const isCollapsed = await page
                .locator(".pr-panel")
                .first()
                .evaluate((el) => el.classList.contains("pr-panel--collapsed"))
                .catch(() => false);
            if (isCollapsed) {
                await cursorClick(page, cursor, prHeader);
                await page.waitForTimeout(1200);
            }
            await page.waitForTimeout(2000);
            for (let i = 0; i < 4; i++) {
                await page.mouse.wheel(0, 500);
                await page.waitForTimeout(2200);
            }
        },
    },
    {
        id: "run-clip-join",
        type: "generate",
        title: "Join the five agent clips into agent-workflow.webm",
        run: async ({ log }) => {
            const parts = [
                "run-clip-1-assign.webm",
                "run-clip-2-revise.webm",
                "run-clip-3-approve-design.webm",
                "run-clip-4-approve-plan.webm",
                "run-clip-5-pr.webm",
            ].map((f) => path.join(L.IMG, f));
            const missing = parts.filter((p) => !fs.existsSync(p));
            if (missing.length)
                throw new Error(`missing clips: ${missing.join(", ")}`);
            const ff = L.findFfmpeg();
            if (!ff) throw new Error("no ffmpeg found");
            const list = path.join(L.IMG, "run-clips.txt");
            fs.writeFileSync(
                list,
                parts.map((p) => `file '${p}'`).join("\n") + "\n",
            );
            const out = path.join(L.IMG, "agent-workflow.webm");
            execFileSync(
                ff,
                [
                    "-y",
                    "-f",
                    "concat",
                    "-safe",
                    "0",
                    "-i",
                    list,
                    "-c",
                    "copy",
                    out,
                ],
                { stdio: "ignore" },
            );
            fs.unlinkSync(list);
            const mb = (fs.statSync(out).size / 1048576).toFixed(2);
            log(`  ✓ agent-workflow.webm → ${mb} MB`);
        },
    },
    {
        id: "split-collapsed",
        type: "screenshot",
        file: "split-collapsed.png",
        title: "Resizable split with the left side collapsed — ASKS for issue id",
        run: async ({ page }) => {
            await openShotIssue(page);
            const splitter = page
                .locator('[data-testid="split-pane-splitter"]')
                .first();
            await splitter.hover({ timeout: 10000 });
            await page.waitForTimeout(300);
            await page
                .locator('[data-testid="split-pane-collapse-start"]')
                .first()
                .click({ timeout: 8000 });
            await page.waitForTimeout(800);
            await L.shootPage(page, "split-collapsed.png");
            await splitter.hover().catch(() => {});
            await page
                .locator('[data-testid="split-pane-reset"]')
                .first()
                .click({ timeout: 8000 })
                .catch(() => {});
        },
    },
    // ── J · Wiki ──
    {
        id: "wiki-pages",
        type: "generate",
        title: "Wiki: shared + project pages, home page, a 2nd version, task links",
        run: async ({ page, log }) => {
            const P = await getProject(page);
            await ensureWikiPages(page, P, "instance", WIKI_SHARED_PAGES, log);
            const bySlug = await ensureWikiPages(
                page,
                P,
                "project",
                WIKI_PROJECT_PAGES,
                log,
            );
            const home = await L.api(
                page,
                "PUT",
                `/api/private/project/${P}/wiki/home`,
                {
                    idPage: bySlug.get(WIKI_HOME_SLUG),
                },
            );
            if (!home.ok)
                throw new Error(
                    `setting the wiki home page failed: ${home.status}`,
                );
            await ensureWikiRevision(page, P, log);
            await ensureWikiTaskLinks(page, P, bySlug, log);
        },
    },
    {
        id: "wiki-page",
        type: "screenshot",
        file: "wiki-page.png",
        title: "Wiki page with the tree, linked tasks and backlinks",
        run: async ({ page }) => {
            await withRail(page, async () => {
                const P = await getProject(page);
                await openWikiPage(page, P, "project/json-formatter");
                await page
                    .getByTestId("wiki-page-title")
                    .waitFor({ state: "visible", timeout: 10000 });
                await L.shootPage(page, "wiki-page.png");
            });
        },
    },
    {
        id: "wiki-editor",
        type: "screenshot",
        file: "wiki-editor.png",
        title: "Wiki editor: toolbar, Markdown and live preview",
        run: async ({ page }) => {
            await withRail(page, async () => {
                const P = await getProject(page);
                await openWikiPage(page, P, "project/color-converter/edit");
                await page
                    .locator(".cm-editor")
                    .first()
                    .waitFor({ state: "visible", timeout: 10000 });
                await page.waitForTimeout(600);
                await L.shootPage(page, "wiki-editor.png");
            });
        },
    },
    {
        id: "wiki-history",
        type: "screenshot",
        file: "wiki-history.png",
        title: "Wiki page history with the change between versions",
        run: async ({ page }) => {
            await withRail(page, async () => {
                const P = await getProject(page);
                await openWikiPage(page, P, "project/json-formatter/history");
                await page
                    .getByTestId("wiki-version")
                    .first()
                    .waitFor({ state: "visible", timeout: 10000 });
                await L.shootPage(page, "wiki-history.png");
            });
        },
    },
    {
        id: "wiki-task-panel",
        type: "screenshot",
        file: "wiki-task-panel.png",
        title: "Wiki panel on a task, opened",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/${WIKI_TASK}`);
            await L.settle(page);
            const panel = page.getByTestId("issue-wiki-panel");
            await panel.scrollIntoViewIfNeeded();
            const panelClass = (await panel.getAttribute("class")) ?? "";
            if (panelClass.includes("wiki-panel--collapsed")) {
                await panel.locator(".wiki-panel__header").click();
            }
            await page
                .getByTestId("issue-wiki-link")
                .first()
                .waitFor({ state: "visible", timeout: 10000 });
            await page.waitForTimeout(400);
            await panel.screenshot({ path: `${L.IMG}/wiki-task-panel.png` });
        },
    },
    {
        id: "wiki-comment-link",
        type: "screenshot",
        file: "wiki-comment-link.png",
        title: "Typing [[ in a comment suggests wiki pages",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/project/${P}/issue/${WIKI_TASK}`);
            await L.settle(page);
            const composer = page.locator(".feed-editor").first();
            const editor = composer.locator(".editor-input").first();
            await composer.scrollIntoViewIfNeeded();
            await editor.click();
            await editor.pressSequentially("Details are in [[gen", {
                delay: 15,
            });
            const picker = page.getByTestId("wiki-link-picker");
            await page
                .getByTestId("wiki-link-option")
                .first()
                .waitFor({ state: "visible", timeout: 8000 });
            await page.waitForTimeout(400);
            const pb = await picker.boundingBox(),
                cb = await composer.boundingBox();
            const x = Math.min(pb.x, cb.x) - 8,
                y = Math.min(pb.y, cb.y) - 8;
            await page.screenshot({
                path: `${L.IMG}/wiki-comment-link.png`,
                clip: {
                    x,
                    y,
                    width: Math.max(pb.x + pb.width, cb.x + cb.width) + 8 - x,
                    height:
                        Math.max(pb.y + pb.height, cb.y + cb.height) + 8 - y,
                },
            });
            await editor.press("Escape");
        },
    },
    {
        id: "wiki-proposal-run",
        type: "manual",
        title: "Let a Rurdesk agent propose a wiki change (only an agent run can)",
        instructions:
            "A wiki proposal can NOT be created through the API or by a person: only a Rurdesk agent\n" +
            "makes one, from its own run, in the implementation stage (MCP tool suggest_wiki_change).\n" +
            "In YOUR browser: assign a DevToolbox task whose code touches a wiki page to a bot (Qwen/Glm),\n" +
            "approve the gated stages and let it reach pr_open. If no Wiki proposal card shows up in the\n" +
            "task's activity, comment on the task asking the agent to propose the wiki change.\n" +
            "Leave the proposal OPEN (do not approve or reject it) so the screenshot shows the buttons.",
    },
    {
        id: "wiki-proposals",
        type: "screenshot",
        file: "wiki-proposals.png",
        title: "Agent proposals: the list and an open proposal with its change",
        run: async ({ page }) => {
            await withRail(page, async () => {
                const P = await getProject(page);
                await openWikiPage(page, P, "proposals");
                const item = page.getByTestId("wiki-proposal-item").first();
                const found = await item
                    .waitFor({ state: "visible", timeout: 10000 })
                    .then(() => true)
                    .catch(() => false);
                if (!found)
                    throw new Error(
                        "no agent proposal in DevToolbox — do the wiki-proposal-run step first",
                    );
                await page
                    .getByTestId("wiki-proposal-detail")
                    .waitFor({ state: "visible", timeout: 10000 });
                await page.waitForTimeout(600);
                await L.shootPage(page, "wiki-proposals.png");
            });
        },
    },

    // ── H · Agent chat ──
    {
        id: "agent-chat-seed",
        type: "generate",
        title: "Agent chat: 4 conversations (sprint, security, backlog + task draft, no project) — waits for real answers",
        run: async ({ page, log }) => {
            const P = await getProject(page);
            for (const [key, chat] of Object.entries(CHATS)) {
                log(`── ${key}`);
                await ensureChat(page, P, chat, log);
            }
        },
    },
    {
        id: "agent-chat-overview",
        type: "screenshot",
        file: "agent-chat-overview.png",
        title: "Agent chat page: the list and the sprint conversation",
        run: async ({ page }) => {
            await openChat(page, "sprint");
            await L.shootPage(page, "agent-chat-overview.png");
        },
    },
    {
        id: "agent-chat-new",
        type: "screenshot",
        file: "agent-chat-new.png",
        title: "New conversation form with the project and the agent picked",
        run: async ({ page }) => {
            const P = await getProject(page);
            await L.gotoApp(page, `${L.BASE}/agent-chat?new=1&idProject=${P}`);
            await page
                .getByTestId("new-conversation-chip")
                .first()
                .waitFor({ state: "visible", timeout: 10000 });
            await L.pickDropdownOption(
                page,
                page.locator("#new-conversation-agent"),
                CHAT_AGENT,
            );
            await page.mouse.click(5, 5);
            await page.waitForTimeout(500);
            await L.shootPage(page, "agent-chat-new.png");
        },
    },
    {
        id: "agent-chat-live-thinking",
        type: "screenshot",
        file: "agent-chat-live-thinking.png",
        title: "Live thinking while the agent answers — SENDS a follow-up in the security conversation",
        run: async ({ page, log }) => {
            const conversation = await openChat(page, "security");
            await page
                .locator('.agent-chat-composer [contenteditable="true"]')
                .fill(CHATS.security.liveFollowUp);
            await page
                .locator(".agent-chat-composer")
                .getByTestId("message-editor-send")
                .click();
            const live = page.locator('[data-testid="chat-thinking"].is-live');
            await live.waitFor({
                state: "visible",
                timeout: CHAT_TURN_TIMEOUT_MS,
            });
            // A few streamed lines, so the shot shows the agent reading the project.
            await page
                .waitForFunction(
                    (sel) =>
                        (document.querySelector(sel)?.textContent?.length ??
                            0) > 400,
                    '[data-testid="chat-thinking"].is-live',
                    { timeout: 5 * 60 * 1000 },
                )
                .catch(() => log("few thinking lines yet — shooting them"));
            await L.shootPage(page, "agent-chat-live-thinking.png");
            await waitChatAnswer(
                page,
                conversation.idConversation,
                "text",
                log,
            );
        },
    },
    {
        id: "agent-chat-task-draft",
        type: "screenshot",
        file: ["agent-chat-task-draft.png", "agent-chat-task-dialog.png"],
        title: "Task draft card in the backlog conversation, then its save dialog (cancelled)",
        run: async ({ page }) => {
            await openChat(page, "backlog");
            const card = page.getByTestId("task-draft-card").last();
            await card.waitFor({ state: "visible", timeout: 15000 });
            await card.scrollIntoViewIfNeeded();
            await page.waitForTimeout(500);
            await L.shootPage(page, "agent-chat-task-draft.png");
            await card.getByTestId("task-draft-edit").click();
            await page
                .getByTestId("task-draft-title")
                .waitFor({ state: "visible", timeout: 10000 });
            await page.waitForTimeout(600);
            await L.shootPage(page, "agent-chat-task-dialog.png");
            await page.getByTestId("task-draft-cancel").click();
        },
    },
];

// ─────────────────────────────────── runner ───────────────────────────────────

function stepLabel(s, i) {
    const t =
        { generate: "⚙", screenshot: "📸", video: "🎬", manual: "✋" }[
            s.type
        ] || "·";
    const st = { ok: "✓", failed: "✗", skipped: "−" }[s._status] || " ";
    const f = s.file ? `  (${s.file})` : "";
    return `${String(i + 1).padStart(2)}. [${st}] ${t} ${s.id} — ${s.title}${f}`;
}

async function ensureAdmin(page) {
    const tok = await page
        .evaluate(() => localStorage.getItem("Authorization"))
        .catch(() => null);
    if (!tok || L.onLoginPage(page)) {
        try {
            await L.loginAs(page, ADMIN.email, ADMIN.password);
        } catch {
            /* fresh stack: register step handles it */
        }
    }
}

async function runStep(step, shared) {
    const log = (m) => console.log(`    ${m}`);
    if (step.type === "manual") {
        console.log(`\n✋ MANUAL — ${step.title}`);
        if (step.instructions)
            console.log(
                step.instructions
                    .split("\n")
                    .map((l) => "   " + l)
                    .join("\n"),
            );
        const a = (
            await L.promptLine("   done? press Enter (or type s to skip) → ")
        )
            .trim()
            .toLowerCase();
        step._status = a === "s" ? "skipped" : "ok";
        if (step._status === "ok" && step.run)
            await step.run({ page: shared.page, state, log });
        return;
    }
    if (step.type === "video") {
        const { browser, context, page } = await L.launch({ video: true });
        const cursor = L.cursorState();
        const t0 = Date.now();
        let markMs = null;
        const mark = () => {
            if (markMs === null) markMs = Date.now();
        };
        try {
            await L.loginAs(page, ADMIN.email, ADMIN.password);
            await step.run({ page, cursor, mark, log, state });
        } finally {
            await context.close();
            await browser.close();
        }
        const offset = markMs ? Math.max(0, (markMs - t0) / 1000 - 0.4) : 0;
        L.finalizeWebm(step.file, offset);
        return;
    }
    // generate / screenshot use the shared admin session
    await ensureAdmin(shared.page);
    await step.run({ page: shared.page, cursor: shared.cursor, log, state });
}

async function execWithConfirm(step, shared, auto) {
    while (true) {
        step._status = "pending";
        let error = null;
        try {
            await runStep(step, shared);
        } catch (e) {
            error = e;
        }
        if (step.type === "manual") return true; // status set inside
        if (error) {
            step._status = "failed";
            console.log(
                `  ✗ ${step.id}: ${String(error.message).split("\n")[0]}`,
            );
            const a = (await L.promptLine("  [r=retry / s=skip / q=quit] → "))
                .trim()
                .toLowerCase();
            if (a === "r") continue;
            if (a === "q") return false;
            step._status = "skipped";
            return true;
        }
        if (step.type === "generate") {
            step._status = step._status === "skipped" ? "skipped" : "ok";
            console.log(`  ✓ ${step.id}`);
            return true;
        }
        // screenshot / video → confirm
        step._status = "ok";
        const files = Array.isArray(step.file) ? step.file : [step.file];
        files.forEach((f) => console.log(`  ✓ ${step.id} → ${L.IMG}/${f}`));
        if (auto) return true;
        const a = (await L.promptLine("  [Enter=ok / r=retry / s=skip] → "))
            .trim()
            .toLowerCase();
        if (a === "r") continue;
        if (a === "s") {
            step._status = "skipped";
        }
        return true;
    }
}

async function main() {
    const argv = process.argv.slice(2);
    if (argv.includes("--list")) {
        STEPS.forEach((s, i) => console.log(stepLabel(s, i)));
        return;
    }

    const { browser, context, page } = await L.launch();
    const shared = { page, cursor: L.cursorState() };
    try {
        if (argv.length && !argv[0].startsWith("--")) {
            const step = STEPS.find((s) => s.id === argv[0]);
            if (!step) {
                console.error(`unknown step: ${argv[0]} (see --list)`);
                return;
            }
            await execWithConfirm(step, shared, false);
            return;
        }
        // interactive TUI
        let lastRun = -1;
        while (true) {
            console.log("\n=== DevToolbox demo scenario ===");
            STEPS.forEach((s, i) => console.log(stepLabel(s, i)));
            const cmd = (
                await L.promptLine(
                    '\nstep # · n next · "a N" all-from-N · "N-M" range (auto) · q quit → ',
                )
            ).trim();
            if (cmd === "q" || cmd === "") break;
            let start,
                end,
                auto = false;
            const range = cmd.match(/^(\d+)\s*-\s*(\d+)$/);
            if (cmd === "n") {
                start = lastRun + 1;
                end = start + 1;
            } else if (cmd.startsWith("a")) {
                auto = true;
                start = (parseInt(cmd.slice(1).trim(), 10) || 1) - 1;
                end = STEPS.length;
            } else if (range) {
                auto = true;
                start = parseInt(range[1], 10) - 1;
                end = parseInt(range[2], 10);
            } else {
                start = (parseInt(cmd, 10) || 0) - 1;
                end = start + 1;
            }
            if (start < 0 || start >= STEPS.length) {
                console.log(
                    start >= STEPS.length
                        ? "already at the last step"
                        : "out of range",
                );
                continue;
            }
            end = Math.min(end, STEPS.length);
            let cont = true;
            for (let i = start; i < end && cont; i++) {
                console.log(`\n▶ ${stepLabel(STEPS[i], i)}`);
                cont = await execWithConfirm(STEPS[i], shared, auto);
                lastRun = i;
            }
        }
    } finally {
        await context.close();
        await browser.close();
    }
}

main();
