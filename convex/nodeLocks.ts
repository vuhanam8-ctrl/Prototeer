import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireAccess, requireEditor } from "./lib/access";

const LEASE_MS = 40_000;
const MAX_PROJECT_LOCKS = 120;
const credentials = { publicId: v.string(), token: v.string() };
const node = { toolId: v.string(), nodeId: v.string() };
const lease = { clientId: v.string(), leaseId: v.string() };
const leaseArgs = { ...credentials, ...node, ...lease };
type Lease = { clientId: string; leaseId: string };

export function validNodeId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(value);
}

function checkNode(toolId: string, nodeId?: string) {
  if (!validNodeId(toolId) || (nodeId !== undefined && !validNodeId(nodeId))) {
    throw new ConvexError({ code: "invalid_behavior_node" });
  }
}

function checkLease(args: Lease) {
  if (!/^[A-Za-z0-9_-]{16,100}$/.test(args.clientId) || !/^[A-Za-z0-9_-]{43,100}$/.test(args.leaseId)) {
    throw new ConvexError({ code: "invalid_node_lease" });
  }
}

function findLock(ctx: QueryCtx | MutationCtx, projectId: Id<"projects">, toolId: string, nodeId: string) {
  return ctx.db.query("nodeLocks").withIndex("by_project_node", q =>
    q.eq("projectId", projectId).eq("toolId", toolId).eq("nodeId", nodeId),
  ).unique();
}

function activeForTool(ctx: QueryCtx | MutationCtx, projectId: Id<"projects">, toolId: string, now: number) {
  return ctx.db.query("nodeLocks").withIndex("by_project_tool_expiry", q =>
    q.eq("projectId", projectId).eq("toolId", toolId).gt("expiresAt", now),
  );
}

function activeForProject(ctx: QueryCtx | MutationCtx, projectId: Id<"projects">, now: number) {
  return ctx.db.query("nodeLocks").withIndex("by_project_expiry", q =>
    q.eq("projectId", projectId).gt("expiresAt", now),
  );
}

function matches(lock: Doc<"nodeLocks">, candidate: Lease) {
  return lock.clientId === candidate.clientId && lock.leaseId === candidate.leaseId;
}

export async function requireNodeWritable(
  ctx: MutationCtx, projectId: Id<"projects">, toolId: string, nodeId: string, candidate?: Lease,
) {
  if (candidate) checkLease(candidate);
  const lock = await findLock(ctx, projectId, toolId, nodeId);
  if (lock && lock.expiresAt > Date.now()) {
    if (!candidate || !matches(lock, candidate)) throw new ConvexError({ code: "node_locked" });
  } else if (candidate) {
    throw new ConvexError({ code: "node_lock_lost" });
  }
}

export async function requireUnlockedTool(ctx: MutationCtx, projectId: Id<"projects">, toolId: string) {
  if (await activeForTool(ctx, projectId, toolId, Date.now()).first()) {
    throw new ConvexError({ code: "node_locked" });
  }
}

export async function requireUnlockedBoard(ctx: MutationCtx, projectId: Id<"projects">) {
  if (await activeForProject(ctx, projectId, Date.now()).first()) {
    throw new ConvexError({ code: "board_has_node_locks" });
  }
}

export const list = query({
  args: { ...credentials, toolId: v.string() },
  handler: async (ctx, args) => {
    checkNode(args.toolId);
    const { project } = await requireAccess(ctx, args.publicId, args.token);
    const rows = await activeForTool(ctx, project._id, args.toolId, Date.now()).take(MAX_PROJECT_LOCKS);
    return rows.map(({ nodeId, clientId, displayName, expiresAt }) => ({ nodeId, clientId, displayName, expiresAt }));
  },
});

export const acquire = mutation({
  args: { ...leaseArgs, displayName: v.string() },
  handler: async (ctx, args) => {
    checkNode(args.toolId, args.nodeId);
    checkLease(args);
    const { project, capability } = await requireAccess(ctx, args.publicId, args.token);
    requireEditor(capability.role);
    if (project.simulationStatus !== "paused") throw new ConvexError({ code: "pause_before_editing" });
    const now = Date.now();
    const current = await findLock(ctx, project._id, args.toolId, args.nodeId);
    const active = current !== null && current.expiresAt > now;
    if (active && !matches(current, args)) {
      return { status: "locked" as const, displayName: current.displayName, expiresAt: current.expiresAt };
    }
    if (!active && (await activeForProject(ctx, project._id, now).take(MAX_PROJECT_LOCKS)).length >= MAX_PROJECT_LOCKS) {
      throw new ConvexError({ code: "project_node_lock_limit" });
    }
    const expiresAt = now + LEASE_MS;
    const data = { clientId: args.clientId, leaseId: args.leaseId, displayName: args.displayName.trim().slice(0, 36) || "Another editor", expiresAt };
    if (current) await ctx.db.patch(current._id, data);
    else await ctx.db.insert("nodeLocks", { projectId: project._id, toolId: args.toolId, nodeId: args.nodeId, ...data });
    return { status: "acquired" as const, leaseId: args.leaseId, expiresAt };
  },
});

export const renew = mutation({
  args: leaseArgs,
  handler: async (ctx, args) => {
    checkNode(args.toolId, args.nodeId);
    checkLease(args);
    const { project, capability } = await requireAccess(ctx, args.publicId, args.token);
    requireEditor(capability.role);
    const current = await findLock(ctx, project._id, args.toolId, args.nodeId);
    const now = Date.now();
    if (project.simulationStatus !== "paused" || !current || current.expiresAt <= now || !matches(current, args)) {
      return { status: "lost" as const };
    }
    const expiresAt = now + LEASE_MS;
    await ctx.db.patch(current._id, { expiresAt });
    return { status: "acquired" as const, leaseId: args.leaseId, expiresAt };
  },
});

export const release = mutation({
  args: leaseArgs,
  handler: async (ctx, args) => {
    checkNode(args.toolId, args.nodeId);
    checkLease(args);
    const { project, capability } = await requireAccess(ctx, args.publicId, args.token);
    requireEditor(capability.role);
    const current = await findLock(ctx, project._id, args.toolId, args.nodeId);
    if (!current || !matches(current, args)) return false;
    await ctx.db.delete(current._id);
    return true;
  },
});

export const cleanupExpired = internalMutation({
  args: {},
  handler: async ctx => {
    const expired = await ctx.db.query("nodeLocks").withIndex("by_expiry", q =>
      q.lte("expiresAt", Date.now()),
    ).take(300);
    for (const lock of expired) await ctx.db.delete(lock._id);
    return expired.length;
  },
});
