import assert from "node:assert/strict";
import fs from "node:fs";

const read = file => fs.readFileSync(new URL(file, import.meta.url), "utf8");
const schema = read("./convex/schema.ts");
const access = read("./convex/lib/access.ts");
const projects = read("./convex/projects.ts");
const collaboration = read("./convex/collaboration.ts");
const simulation = read("./convex/simulation.ts");
const assets = read("./convex/assets.ts");
const analytics = read("./convex/analytics.ts");
const nodeLocks = read("./convex/nodeLocks.ts");
const crons = read("./convex/crons.ts");
let passed = 0;

function test(name, run) {
  try {
    run();
    passed++;
  } catch (error) {
    error.message = `${name}: ${error.message}`;
    throw error;
  }
}

test("capabilities store digests and never raw access keys", () => {
  const capabilityTable = schema.match(/projectCapabilities:[\s\S]*?\n\s*presence:/)?.[0] ?? "";
  assert.match(capabilityTable, /tokenDigest: v\.string\(\)/);
  assert.doesNotMatch(capabilityTable, /\n\s*(?:token|accessKey):/);
  assert.match(access, /crypto\.subtle\.digest\("SHA-256"/);
  assert.match(access, /token\.length < 43/);
});

test("every collaboration entry point authorizes the capability", () => {
  for (const name of ["submitOperation", "tail", "updatePresence", "listPresence"]) {
    const section = collaboration.split(`export const ${name}`)[1]?.split("export const ")[0] ?? "";
    assert.match(section, /requireAccess\(/, name);
  }
  assert.match(collaboration.split("export const submitOperation")[1], /requireEditor\(capability\.role\)/);
});

test("shared simulation uses controller identity, generation fencing and leases", () => {
  assert.match(simulation, /simulationController !== args\.sessionId/);
  assert.match(simulation, /simulationGeneration !== args\.generation/);
  assert.match(simulation, /simulationLeaseUntil/);
  assert.match(simulation, /simulationSourceRevision/);
});

test("snapshots and operation replay stay bounded", () => {
  const openLimit = Number(projects.match(/OPEN_OPERATION_LIMIT = (\d+)/)?.[1]);
  assert.ok(openLimit >= 1 && openLimit <= 4);
  assert.match(collaboration, /OPERATION_PAGE_SIZE = 10/);
  assert.match(projects, /pruneCheckpointedOperations/);
  assert.match(schema, /revisionChunks:/);
});

test("node locks require edit capability, use tab leases and protect both node and snapshot writes", () => {
  assert.match(schema, /by_project_node", \["projectId", "toolId", "nodeId"\]/);
  assert.match(schema, /by_project_tool_expiry", \["projectId", "toolId", "expiresAt"\]/);
  const list = nodeLocks.split("export const list")[1].split("export const ")[0];
  assert.match(list, /requireAccess\(/);
  assert.doesNotMatch(list, /leaseId/);
  for (const name of ["acquire", "renew", "release"]) {
    const handler = nodeLocks.split(`export const ${name}`)[1].split("export const ")[0];
    assert.match(handler, /requireAccess\(/);
    assert.match(handler, /requireEditor\(capability\.role\)/);
  }
  assert.match(nodeLocks, /lock\.clientId === candidate\.clientId && lock\.leaseId === candidate\.leaseId/);
  assert.match(crons, /internal\.nodeLocks\.cleanupExpired/);
  assert.match(collaboration, /await requireNodeWritable\(/);
  assert.match(collaboration, /await requireUnlockedTool\(/);
  assert.match(collaboration, /expectedGraphVersion \?\? 0/);
  assert.match(projects, /export const checkpoint[\s\S]*?await requireUnlockedBoard\(/);
  assert.match(projects, /export const restoreRevision[\s\S]*?await requireUnlockedBoard\(/);
  assert.match(simulation, /export const start[\s\S]*?await requireUnlockedBoard\(/);
});

test("artwork uses authorized Convex storage grants", () => {
  for (const name of ["createUploadUrl", "finalizeUpload", "list", "get", "remove"]) {
    const section = assets.split(`export const ${name}`)[1]?.split("export const ")[0] ?? "";
    assert.match(section, /requireAccess\(/, name);
  }
  assert.match(assets, /ctx\.storage\.generateUploadUrl\(\)/);
  assert.match(assets, /ctx\.storage\.getUrl/);
  assert.match(assets, /MAX_PROJECT_ASSET_BYTES/);
});

test("analytics is site-wide, bounded and private to the deployment admin", () => {
  assert.match(schema, /analyticsSessions:/);
  assert.match(schema, /analyticsEvents:/);
  assert.match(schema, /analyticsHeatmapBins:/);
  const analyticsTables = schema.match(/analyticsSessions:[\s\S]*?\n\s*\}\);/)?.[0] ?? "";
  assert.doesNotMatch(analyticsTables, /projectId|projectJson|artwork|description|accessKey/);
  assert.match(analytics, /PROTOTEER_ANALYTICS_ADMIN_SHA256/);
  for (const name of ["exportSessions", "exportEvents", "exportHeatmap", "clear"]) {
    const section = analytics.split(`export const ${name}`)[1]?.split("export const ")[0] ?? "";
    assert.match(section, /requireAnalyticsAdmin\(args\.adminKey\)/, name);
    assert.doesNotMatch(section, /requireAccess|requireOwner/, name);
  }
  for (const name of ["startSession", "endSession", "ingestEvents", "ingestHeatmap"]) {
    const section = analytics.split(`export const ${name}`)[1]?.split("export const ")[0] ?? "";
    assert.doesNotMatch(section, /requireAccess|publicId|token/, name);
  }
  assert.match(analytics, /"control_clicked"/);
  assert.match(analytics, /MAX_EVENTS_PER_BATCH/);
  assert.match(analytics, /MAX_HEATMAP_SAMPLES_PER_SESSION/);
});

console.log(`${passed} backend contract tests passed.`);
