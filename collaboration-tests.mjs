import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { bootEditor } from "./editor-smoke.mjs";

const context = vm.createContext({ console });
vm.runInContext(fs.readFileSync(new URL("./public/project-operations.js", import.meta.url), "utf8"), context);
const ops = context.PrototeerProjectOps;
const adapterContext = vm.createContext({ console, TextEncoder, structuredClone, URL, URLSearchParams });
adapterContext.globalThis = adapterContext;
vm.runInContext(fs.readFileSync(new URL("./public/collaboration.js", import.meta.url), "utf8"), adapterContext);
const adapter = adapterContext.PrototeerCollaboration;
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

function project(overrides = {}) {
  return {
    id: "project-1",
    name: "Test project",
    year: 1,
    tools: [],
    stats: [],
    tagDefs: [],
    zones: [],
    directors: [],
    entities: [],
    factions: [],
    history: [],
    historySettings: { enabled: false },
    tutorial: {},
    events: [],
    messageRoutes: [],
    messageDebug: [],
    signals: [],
    ...overrides,
  };
}

test("world diffs are deterministic and reconstruct the edited project", () => {
  const before = project({
    tools: [{ id: "tool-a", name: "A", color: "#000000" }],
    zones: [{ id: "zone-a", name: "Area", enabled: true, cells: [1, 3] }],
  });
  const after = project({
    name: "Renamed",
    tools: [
      { id: "tool-a", name: "A", color: "#ffffff" },
      { id: "tool-b", name: "B", color: "#808080" },
    ],
    zones: [{ id: "zone-a", name: "Area", enabled: true, cells: [2, 3] }],
    year: 2,
  });
  const first = ops.diffWorld(before, after, { "tools:tool-a": 4, "root:name": 2 });
  const second = ops.diffWorld(structuredClone(before), structuredClone(after), { "tools:tool-a": 4, "root:name": 2 });
  assert.deepEqual(JSON.parse(JSON.stringify(first)), JSON.parse(JSON.stringify(second)));
  assert.equal(first.find((item) => item.resourceKey === "tools:tool-a").expectedVersion, 4);
  assert.equal(first.find((item) => item.kind === "renameProject").expectedVersion, 2);
  const rebuilt = ops.applyOperations(before, first);
  assert.equal(ops.stableStringify(rebuilt), ops.stableStringify(after));
  assert.equal(before.name, "Test project", "diff/apply must not mutate the caller's project");
});

test("independent zone cell edits merge instead of replacing the zone", () => {
  const base = project({ zones: [{ id: "zone-a", name: "Area", cells: [] }] });
  const first = ops.diffWorld(base, project({ zones: [{ id: "zone-a", name: "Area", cells: [4] }] }));
  const second = ops.diffWorld(base, project({ zones: [{ id: "zone-a", name: "Area", cells: [9] }] }));
  let merged = ops.applyOperations(base, first);
  merged = ops.applyOperations(merged, second);
  assert.deepEqual(Array.from(merged.zones[0].cells), [4, 9]);
});

test("zone metadata updates preserve cells received from another editor", () => {
  const base = project({ zones: [{ id: "zone-a", name: "Area", color: "#000000", cells: [5] }] });
  const changed = project({ zones: [{ id: "zone-a", name: "Renamed area", color: "#000000", cells: [5] }] });
  const metadata = ops.diffWorld(base, changed).find((item) => item.kind === "setRecord");
  assert.equal(Object.hasOwn(metadata.payload.value, "cells"), false);
  const withRemoteCell = project({ zones: [{ id: "zone-a", name: "Area", color: "#000000", cells: [5, 8] }] });
  const applied = ops.applyOperation(withRemoteCell, metadata);
  assert.equal(applied.zones[0].name, "Renamed area");
  assert.deepEqual(Array.from(applied.zones[0].cells), [5, 8]);
});

function graphProject() {
  return project({
    tools: [{
      id: "tool-a",
      name: "Creature",
      brain: [
        { id: "root", type: "sequence", label: "Root" },
        { id: "step-a", type: "selector", label: "Explore" },
        { id: "step-b", type: "action", label: "Wait" },
      ],
      edges: [["root", "step-a"], ["step-a", "step-b"]],
    }],
  });
}

test("independent node edits and unrelated tool metadata replay without overwriting each other", () => {
  const base = graphProject();
  const first = structuredClone(base);
  const second = structuredClone(base);
  const renamed = structuredClone(base);
  first.tools[0].brain[1].label = "Search";
  second.tools[0].brain[2].x = 320;
  renamed.tools[0].name = "Scout";
  const versions = { "tools:tool-a": 8, "brainGeneration:tool-a": 2, "brain:tool-a:step-a": 3 };
  const [firstEdit] = ops.diffWorld(base, first, versions);
  const [secondEdit] = ops.diffWorld(base, second, versions);
  const [rename] = ops.diffWorld(base, renamed, versions);
  assert.equal(firstEdit.kind, "setBehaviorNode");
  assert.equal(firstEdit.expectedGraphVersion, 2);
  assert.equal(firstEdit.expectedVersion, 3);
  assert.equal(secondEdit.expectedVersion, 0);
  assert.notEqual(firstEdit.resourceKey, secondEdit.resourceKey);
  assert.equal(rename.payload.preserveBehavior, true);
  assert.equal(Object.hasOwn(rename.payload.value, "brain"), false);
  const merged = ops.applyOperations(base, [firstEdit, secondEdit, rename]);
  assert.equal(merged.tools[0].brain[1].label, "Search");
  assert.equal(merged.tools[0].brain[2].x, 320);
  assert.equal(merged.tools[0].name, "Scout");
  assert.equal(ops.stableStringify(merged.tools[0].edges), ops.stableStringify(base.tools[0].edges));
  const nextVersions = ops.advanceVersions(versions, [
    { ...firstEdit, resultingVersion: 4, affectedVersions: { "tools:tool-a": 9 } },
    { ...secondEdit, resultingVersion: 1, affectedVersions: { "tools:tool-a": 10 } },
  ]);
  assert.equal(nextVersions.get("tools:tool-a"), 10);
});

test("child order is independent, and replay preserves a valid graph after concurrent deletion", () => {
  const base = graphProject();
  const reconnected = structuredClone(base);
  const removed = structuredClone(base);
  reconnected.tools[0].edges.push(["root", "step-b"]);
  removed.tools[0].brain.pop();
  removed.tools[0].edges.pop();
  const [connect] = ops.diffWorld(base, reconnected);
  const deletes = ops.diffWorld(base, removed);
  assert.equal(connect.kind, "setBehaviorChildren");
  assert.equal(connect.resourceKey, "brainChildren:tool-a:root");
  assert.deepEqual(Array.from(connect.payload.children), ["step-a", "step-b"]);
  assert.equal(deletes.length, 1);
  assert.equal(deletes[0].kind, "deleteBehaviorNode");
  for (const changes of [[connect, ...deletes], [...deletes, connect]]) {
    assert.equal(ops.stableStringify(ops.applyOperations(base, changes)), ops.stableStringify(removed));
  }
  const cycle = { ...connect, payload: { toolId: "tool-a", nodeId: "step-a", children: ["root", "step-a", "step-b"] } };
  assert.equal(ops.stableStringify(ops.applyOperation(base, cycle)), ops.stableStringify(base));
});

test("whole-tree replacement remains atomic and ordinary node type changes prune invalid child links", () => {
  const base = graphProject();
  const replaced = structuredClone(base);
  replaced.tools[0].brain.splice(1);
  replaced.tools[0].edges = [];
  const replace = ops.diffWorld(base, replaced);
  assert.equal(replace.length, 1);
  assert.equal(replace[0].kind, "setRecord");
  assert.equal(ops.stableStringify(ops.applyOperations(base, replace)), ops.stableStringify(replaced));
  const leaf = structuredClone(base);
  leaf.tools[0].brain[1].type = "action";
  leaf.tools[0].edges.pop();
  const changeLeaf = ops.diffWorld(base, leaf);
  assert.equal(changeLeaf.length, 1);
  assert.equal(changeLeaf[0].kind, "setBehaviorNode");
  assert.equal(ops.stableStringify(ops.applyOperations(base, changeLeaf)), ops.stableStringify(leaf));
});

test("large zone strokes are split into backend-sized operations", () => {
  const cells = Array.from({ length: 1201 }, (_, index) => index);
  const before = project({ zones: [{ id: "zone-a", name: "Area", cells: [] }] });
  const after = project({ zones: [{ id: "zone-a", name: "Area", cells }] });
  const changes = ops.diffWorld(before, after).filter((item) => item.kind === "paintZoneCells");
  assert.equal(changes.length, 2);
  assert.equal(changes.flatMap((item) => item.payload.add).length, 1201);
  assert.ok(changes.every((item) => item.payload.add.length + item.payload.remove.length <= ops.MAX_ZONE_CHANGES));
});

test("record deletion only removes the addressed stable ID", () => {
  const before = project({ stats: [{ id: "a", name: "A" }, { id: "b", name: "B" }] });
  const after = project({ stats: [{ id: "b", name: "B" }] });
  const changes = ops.diffWorld(before, after);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].kind, "deleteRecord");
  assert.deepEqual(Array.from(ops.applyOperations(before, changes).stats, (item) => item.id), ["b"]);
});

test("root deletion is explicit and does not serialize undefined", () => {
  const before = project({ tutorial: { active: true } });
  const after = project();
  delete after.tutorial;
  const change = ops.diffWorld(before, after).find((item) => item.resourceKey === "root:tutorial");
  assert.equal(change.payload.delete, true);
  const applied = ops.applyOperation(before, JSON.parse(JSON.stringify(change)));
  assert.equal(Object.hasOwn(applied, "tutorial"), false);
});

test("version advancement accepts authoritative server versions", () => {
  const versions = ops.advanceVersions({ "root:name": 1 }, [
    { resourceKey: "root:name", expectedVersion: 1, resultingVersion: 7 },
    { resourceKey: "stats:a", expectedVersion: 0 },
  ]);
  assert.equal(versions.get("root:name"), 7);
  assert.equal(versions.get("stats:a"), 1);
});

test("unsupported operations cannot mutate a project", () => {
  assert.throws(() => ops.applyOperation(project(), { kind: "replaceProject", payload: {} }), /Unsupported/);
});

test("UTF-8 snapshot chunks reassemble exactly without splitting artwork or Unicode", () => {
  const original = { name: "Shared 🙂 project", text: "🙂".repeat(180000) };
  const snapshot = adapter.splitUtf8(original);
  assert.ok(snapshot.chunks.length > 1);
  assert.deepEqual(JSON.parse(snapshot.chunks.join("")), original);
  assert.equal(snapshot.chunks.reduce((total, chunk) => total + new TextEncoder().encode(chunk).length, 0), snapshot.byteLength);
  assert.ok(snapshot.chunks.every((chunk) => new TextEncoder().encode(chunk).length <= 650000));
});

test("shared capability secrets stay in the URL fragment", () => {
  adapterContext.location = { href: "https://example.test/Prototeer/dev/" };
  const shared = new URL(adapter.accessUrl("project_1234567890", "a".repeat(64), "https://demo.convex.cloud"));
  assert.equal(shared.search, "");
  assert.match(shared.hash, /project=/);
  assert.match(shared.hash, /access=/);
  assert.match(shared.hash, /backend=/);
});

test("remote edits preserve the local camera and open editor", () => {
  let hooks;
  const fakeCollaboration = {
    create(options) {
      hooks = options.hooks;
      return {
        active: () => true,
        canEdit: () => true,
        editableWorld: () => null,
        projectChanged() {},
        setPresence() {},
        joinFromLocation: async () => null,
        role: () => "editor",
      };
    },
  };
  const { editor, get } = bootEditor({ globals: { PrototeerCollaboration: fakeCollaboration, PrototeerProjectOps: ops } });
  editor.setMode("pan");
  get("board").onpointerdown({ clientX: 100, clientY: 100, pointerId: 1 });
  get("board").onpointermove({ clientX: 160, clientY: 130, pointerId: 1 });
  get("board").onpointerup();
  const camera = { ...editor.transform() };
  get("help").click();
  assert.equal(get("dialog").open, true);
  const before = editor.world().tools[0];
  hooks.onRemoteOperations([{
    kind: "setRecord",
    resourceKey: `tools:${before.id}`,
    payload: { collection: "tools", id: before.id, value: { ...structuredClone(before), name: "Remote rename" } },
  }]);
  assert.equal(editor.world().tools[0].name, "Remote rename");
  assert.equal(get("dialog").open, true);
  assert.equal(JSON.stringify(editor.transform()), JSON.stringify(camera));
});

console.log(`${passed} collaboration operation tests passed.`);
