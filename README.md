# Prototeer

A monochrome simulation editor with custom brushes, creatures, artwork, explicit stats and tags, interaction rules, behavior trees, utility scoring, optional directors, painted and object-relative zones, and a runnable example.

## Open the portable version

Open docs/dev/index.html directly in a modern browser, or extract Prototeer.zip and open index.html. The HTML includes its CSS and JavaScript. No installation, server, account, internet connection, module loader or external fonts are needed.

**New Project** on the front page opens a form for the project name. After creation, the project page shows its name and a **Board 1** preview. Select a board card to enter the workspace, or use **Add Board** to create another board. Open **Projects** from the front page for saved projects and JSON import. The pursuit demo is also available from the front page.

Save project uses IndexedDB in the current browser. Each board keeps its own editable data and artwork. **Export** downloads that board as JSON. **Import JSON** opens it again. Browser storage can be blocked, cleared, or scoped differently for file URLs; keep JSON exports. If a browser save fails, Save downloads a project file instead. Existing saved boards and project files remain compatible.

## Export to Unity

Use **Export to Unity** to download selected definitions and compatible behavior trees as a `.prototeer.json` file. Download **Unity tools** from the same dialog and extract the ZIP into your Unity project. The importer creates native editable Behavior graphs and reusable definitions for your GameObjects. This release targets Unity 6000.6.10f1 and Unity Behavior 1.0.17. See [Unity setup and supported behavior](unity/README.md).

## Develop and package

Use the already installed Node.js and pnpm workspace.

- pnpm test: simulation, editor reconstruction, collaboration operations, analytics privacy and portable integration tests.
- pnpm run test:portable: standalone build and browser-storage integration tests.
- pnpm run build: regenerate the self-contained docs/dev/index.html.
- pnpm run package: build the ZIP, extracted portable folder and clean GitHub upload folder.
- pnpm run dev: optional local server with disk project saves in data/ at http://localhost:3000.
- pnpm convex:dev: configure and develop the Convex backend.
- pnpm convex:deploy: deploy the Convex functions after the developer has selected a Convex project.

The portable build keeps the full editor and simulation. With no Convex deployment URL it remains browser-local and makes no network requests. JSON import/export remains the portable recovery path.

## Anonymous online projects

The development source includes an optional Convex backend for desktop collaboration. Testers do not create accounts. **Invite** on a project page copies the project's boards to the connected deployment and creates a link to the board list. Links default to **Can view**. The owner can explicitly choose **Can edit**, revoke links and download the owner recovery key. Each link applies to current and newly added boards in that project. Existing single-board links keep working. Access secrets stay in the URL fragment and only their SHA-256 digests are stored by Convex.

Shared projects synchronize incremental board, definition, zone and graph edits. Opening or dragging a behavior node reserves it until the editor saves, cancels, or disconnects long enough for the reservation to expire. Other editors can keep working on different nodes. Camera, selection, and open panels stay local. Full project checkpoints provide revisions. Uploaded artwork is preserved in snapshots and mirrored through Convex File Storage for live artwork changes.

One leased browser controls a shared simulation timeline. Other browsers receive its frames; the editable project remains separate and becomes the starting point of the next run. Shared editing is intentionally desktop-only in this version.

Customer usage collection is optional and consent-gated. When the Convex URL is configured, it records allowlisted editor actions and aggregated click, pointer and scroll heatmap bins across the site. It rejects project descriptions, artwork, project JSON, control values and access keys. Customers never receive analytics read, export or deletion controls; their Export button remains project export only. There is no AI analytics feature and mouse movement is not presented as eye tracking.

## Private raw analytics desk

`docs/dev/analytics-admin.html` is an unlinked, `noindex` owner desk for reading the raw Convex sessions, events and heatmap-bin tables. It paginates records, supports backend filters, exports bounded JSON/CSV files and can delete analytics. It never accepts shared-project owner/editor/viewer links. Access requires a separate high-entropy analytics admin key held only in memory by the page.

1. Run `pnpm analytics:key`. Keep the printed admin key private and retain the printed SHA-256 digest.
2. After selecting the Convex project, set `PROTOTEER_ANALYTICS_ADMIN_SHA256` to that digest on production with `pnpm exec convex env set PROTOTEER_ANALYTICS_ADMIN_SHA256 --prod` or through the production deployment settings.
3. Deploy `convex/`, then build/package with `PROTOTEER_CONVEX_URL` set to the deployment's `https://...convex.cloud` URL.
4. Open `/Prototeer/dev/analytics-admin.html` directly and enter the deployment URL and private raw key. The key is never stored in the page URL or browser storage.

Without the developer deployment step, the same editor build continues to work locally/offline, but collaboration and usage collection remain disconnected.

## Website versions

The development build is in [docs/dev/](docs/dev/).


The root source files build the development app under docs/dev/. Preserve docs/index.html and docs/Prototeer.zip as the frozen submitted version. GitHub Pages serves main /docs. npm run package creates the development archive and an upload folder containing only docs/dev/.

## Saved example and rollback

The example has no room zones, east/west state tags or fixed room route. General area covers the walkable floor and is assigned as both creatures’ optional movement boundary. Subject roaming range (10–20 cells), Outer surroundings (5–10 cells) and Inner surroundings (0–4 cells) are editable zones attached to the moving subject. The subject chooses farther random points in its larger range; walls remain unchanged. Normal roaming chooses points in the outer ring without a message. The subject uses existing random Wait nodes (8–24 ticks) before emitting activity at random destination stops. Activity signals send fixed inner-area snapshots through the generic area message field. Investigation and local search then give way to outer roaming. All definitions can be rebuilt through editor controls; tests exercise that reconstruction. Stored destinations remain fixed until the tree chooses again. Existing user saves are never silently replaced.

Previous versions remain available through Git history. This repository uses GitHub Pages; development builds target docs/dev/.

For development publication, upload only the generated outputs/github-upload/docs/dev folder into the repository docs folder. Do not replace docs/index.html, docs/Prototeer.zip, or other submitted files. The development ZIP contains the runnable offline editor and Unity installer.

## Optional movement limits

Edit a creature or moving object and select Allowed movement zones. Empty or absent allowedMovementZones means unrestricted movement within the board and collision boundaries. Multiple selected zones form a union; destinations, full paths, wandering and automatic spawn placement honor it. Disabled selected zones contribute no cells; an empty union prevents movement. Cells between disconnected allowed zones remain forbidden. If an edit or moving boundary leaves a creature outside its allowed union, it stops rather than teleporting or crossing forbidden cells. Manual placement is still an editor operation.
