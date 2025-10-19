import { NextRequest } from "next/server";
import { z } from "zod";
import path from "node:path";
import fs from "node:fs/promises";
import { constants as fsConstants } from "node:fs";

export const runtime = "nodejs";

export type FileNode = {
  name: string;
  path: string;
  type: "file" | "dir";
  children?: FileNode[];
};

const ROOT_DIR = process.cwd();
const IGNORED_DIRECTORIES = new Set([
  "node_modules",
  ".git",
  ".next",
  ".turbo",
  ".cache",
  "dist",
  "build",
]);

const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list"), path: z.string().default("/") }),
  z.object({ action: z.literal("read"), path: z.string() }),
  z.object({ action: z.literal("write"), path: z.string(), content: z.string() }),
  z.object({ action: z.literal("create"), path: z.string(), type: z.enum(["file", "dir"]) }),
  z.object({ action: z.literal("delete"), path: z.string(), recursive: z.boolean().optional() }),
]);

function resolveSafePath(userPath: string): string {
  const normalized = path.posix.normalize(userPath || "/");
  const absolute = path.resolve(
    ROOT_DIR,
    normalized.startsWith("/") ? "." + normalized : path.join("/", normalized)
  );
  if (!absolute.startsWith(ROOT_DIR)) {
    throw Object.assign(new Error("Path outside of project root"), { status: 400 });
  }
  return absolute;
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function listDirectory(dirPath: string, depth: number): Promise<FileNode[]> {
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  const nodes: FileNode[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue; // hide dotfiles by default
    if (entry.isDirectory() && IGNORED_DIRECTORIES.has(entry.name)) continue;

    const fullPath = path.join(dirPath, entry.name);
    const relative = "/" + path.relative(ROOT_DIR, fullPath).split(path.sep).join("/");
    if (entry.isDirectory()) {
      let children: FileNode[] | undefined = undefined;
      if (depth > 0) {
        children = await listDirectory(fullPath, depth - 1);
      }
      nodes.push({ name: entry.name, path: relative, type: "dir", children });
    } else if (entry.isFile()) {
      nodes.push({ name: entry.name, path: relative, type: "file" });
    }
  }
  nodes.sort((a, b) => {
    if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  return nodes;
}

function jsonResponse(data: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(data), {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const body = await req.json();
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) {
      return jsonResponse({ error: "Invalid request", details: parsed.error.format() }, { status: 400 });
    }
    const payload = parsed.data;

    switch (payload.action) {
      case "list": {
        const abs = resolveSafePath(payload.path);
        const stats = await fs.stat(abs);
        if (!stats.isDirectory()) {
          return jsonResponse({ error: "Path is not a directory" }, { status: 400 });
        }
        const children = await listDirectory(abs, 6);
        const node: FileNode = {
          name: payload.path === "/" ? path.basename(ROOT_DIR) || "/" : path.posix.basename(payload.path),
          path: payload.path,
          type: "dir",
          children,
        };
        return jsonResponse({ root: node });
      }
      case "read": {
        const abs = resolveSafePath(payload.path);
        const stats = await fs.stat(abs);
        if (!stats.isFile()) return jsonResponse({ error: "Not a file" }, { status: 400 });
        const content = await fs.readFile(abs, "utf8");
        return jsonResponse({ content });
      }
      case "write": {
        const abs = resolveSafePath(payload.path);
        await fs.mkdir(path.dirname(abs), { recursive: true });
        await fs.writeFile(abs, payload.content, "utf8");
        return jsonResponse({ ok: true });
      }
      case "create": {
        const abs = resolveSafePath(payload.path);
        if (payload.type === "dir") {
          await fs.mkdir(abs, { recursive: true });
        } else {
          await fs.mkdir(path.dirname(abs), { recursive: true });
          const existed = await pathExists(abs);
          if (!existed) await fs.writeFile(abs, "", "utf8");
        }
        return jsonResponse({ ok: true });
      }
      case "delete": {
        const abs = resolveSafePath(payload.path);
        const stats = await fs.stat(abs).catch(() => null);
        if (!stats) return jsonResponse({ ok: true });
        if (stats.isDirectory()) {
          await fs.rm(abs, { recursive: payload.recursive ?? true, force: true });
        } else {
          await fs.unlink(abs);
        }
        return jsonResponse({ ok: true });
      }
      default:
        return jsonResponse({ error: "Unsupported action" }, { status: 400 });
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error";
    const status = (err as any)?.status ?? 500;
    return jsonResponse({ error: message }, { status });
  }
}
