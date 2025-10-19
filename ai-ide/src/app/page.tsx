"use client";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import type { FileNode } from "@/app/api/fs/route";
import { inferLanguageFromPath } from "@/utils/language";
import { create } from "zustand";
import { Folder, File, MessageSquare, Save, Plus, RefreshCw } from "lucide-react";

const Monaco = dynamic(async () => (await import("@monaco-editor/react")).default, {
  ssr: false,
});

type OpenTab = { path: string; content: string };

type EditorStore = {
  tree: FileNode | null;
  openTabs: OpenTab[];
  activePath: string | null;
  setTree: (t: FileNode) => void;
  openFile: (path: string) => Promise<void>;
  saveFile: (path: string, content: string) => Promise<void>;
  setActive: (path: string) => void;
  refreshTree: () => Promise<void>;
};

const useEditorStore = create<EditorStore>((set, get) => ({
  tree: null,
  openTabs: [],
  activePath: null,
  setTree: (t) => set({ tree: t }),
  setActive: (path) => set({ activePath: path }),
  async refreshTree() {
    const res = await fetch("/api/fs", { method: "POST", body: JSON.stringify({ action: "list", path: "/" }) });
    const data = await res.json();
    set({ tree: data.root });
  },
  async openFile(path) {
    const existing = get().openTabs.find((t) => t.path === path);
    if (existing) {
      set({ activePath: path });
      return;
    }
    const res = await fetch("/api/fs", { method: "POST", body: JSON.stringify({ action: "read", path }) });
    const data = await res.json();
    const tab = { path, content: data.content as string };
    set((s) => ({ openTabs: [...s.openTabs, tab], activePath: path }));
  },
  async saveFile(path, content) {
    await fetch("/api/fs", { method: "POST", body: JSON.stringify({ action: "write", path, content }) });
    set((s) => ({ openTabs: s.openTabs.map((t) => (t.path === path ? { ...t, content } : t)) }));
  },
}));

function TreeNode({ node }: { node: FileNode }) {
  const openFile = useEditorStore((s) => s.openFile);
  const [expanded, setExpanded] = useState(true);
  if (node.type === "file") {
    return (
      <div className="pl-3 text-sm cursor-pointer flex items-center gap-2 py-0.5 hover:bg-zinc-100 dark:hover:bg-zinc-800" onClick={() => openFile(node.path)}>
        <File size={14} /> {node.name}
      </div>
    );
  }
  return (
    <div className="pl-2">
      <div className="text-sm cursor-pointer flex items-center gap-2 py-0.5 hover:bg-zinc-100 dark:hover:bg-zinc-800" onClick={() => setExpanded((e) => !e)}>
        <Folder size={14} /> {node.name}
      </div>
      {expanded && (
        <div className="ml-2 border-l border-zinc-200 dark:border-zinc-800">
          {node.children?.map((c) => (
            <TreeNode key={c.path} node={c} />
          ))}
        </div>
      )}
    </div>
  );
}

export default function Home() {
  const { tree, openTabs, activePath, setTree, refreshTree, saveFile, setActive } = useEditorStore();
  const activeTab = useMemo(() => openTabs.find((t) => t.path === activePath) || null, [openTabs, activePath]);

  useEffect(() => {
    refreshTree();
    // preload readme if exists
  }, [refreshTree]);

  return (
    <div className="h-[100dvh] grid grid-cols-[260px_1fr_360px] grid-rows-[42px_1fr]">
      <header className="col-span-3 row-start-1 flex items-center justify-between px-3 border-b border-zinc-200 dark:border-zinc-800">
        <div className="flex items-center gap-2 text-sm font-medium">AI IDE</div>
        <div className="flex items-center gap-2">
          <button className="px-2 py-1 text-xs border rounded flex items-center gap-1" onClick={() => refreshTree()}>
            <RefreshCw size={14} /> Refresh
          </button>
          {activeTab && (
            <button
              className="px-2 py-1 text-xs border rounded flex items-center gap-1"
              onClick={async () => {
                const content = activeTab.content;
                await saveFile(activeTab.path, content);
              }}
            >
              <Save size={14} /> Save
            </button>
          )}
        </div>
      </header>
      <aside className="row-start-2 col-start-1 border-r border-zinc-200 dark:border-zinc-800 overflow-auto">
        <div className="p-2 text-xs uppercase text-zinc-500">Files</div>
        <div className="px-1 pb-4">
          {tree ? <TreeNode node={tree} /> : <div className="p-2 text-sm">Loading...</div>}
        </div>
      </aside>
      <main className="row-start-2 col-start-2 overflow-hidden flex flex-col">
        <div className="h-9 border-b border-zinc-200 dark:border-zinc-800 flex items-center overflow-auto">
          {openTabs.map((t) => (
            <button
              key={t.path}
              onClick={() => setActive(t.path)}
              className={`px-3 h-full text-sm border-r border-zinc-200 dark:border-zinc-800 ${activePath === t.path ? "bg-zinc-100 dark:bg-zinc-800" : ""}`}
            >
              {t.path.split("/").slice(-1)[0]}
            </button>
          ))}
        </div>
        <div className="flex-1 min-h-0">
          {activeTab ? (
            <Monaco
              language={inferLanguageFromPath(activeTab.path)}
              theme="vs-dark"
              value={activeTab.content}
              onChange={(val) => {
                const next = val ?? "";
                const path = activeTab.path;
                useEditorStore.setState((s) => ({
                  openTabs: s.openTabs.map((t) => (t.path === path ? { ...t, content: next } : t)),
                }));
              }}
              options={{ minimap: { enabled: false }, fontSize: 14, wordWrap: "on" }}
              height="100%"
            />
          ) : (
            <div className="h-full flex items-center justify-center text-sm text-zinc-500">
              Open a file from the sidebar
            </div>
          )}
        </div>
      </main>
      <section className="row-start-2 col-start-3 border-l border-zinc-200 dark:border-zinc-800 flex flex-col">
        <div className="h-9 border-b border-zinc-200 dark:border-zinc-800 flex items-center px-2 gap-2 text-sm"><MessageSquare size={16} /> Chat</div>
        <ChatPanel />
      </section>
    </div>
  );
}

function ChatPanel() {
  const activeTab = useEditorStore((s) => s.openTabs.find((t) => t.path === s.activePath) || null);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<{ role: "user" | "assistant"; content: string }[]>([]);

  async function send() {
    if (!input.trim()) return;
    const userMessage = { role: "user" as const, content: input };
    const context = activeTab
      ? `File: ${activeTab.path}\n\n\u003ccontent\u003e\n${activeTab.content}\n\u003c/content\u003e\n\n` + input
      : input;
    setMessages((m) => [...m, userMessage]);
    setInput("");

    const res = await fetch("/api/ai", {
      method: "POST",
      body: JSON.stringify({
        messages: [
          { role: "system", content: "You are an expert code assistant. Reply concisely." },
          { role: "user", content: context },
        ],
        model: "gpt-4o-mini",
      }),
    });

    const reader = res.body?.getReader();
    const decoder = new TextDecoder();
    let assistant = "";
    while (true) {
      const { done, value } = (await reader?.read()) ?? { done: true, value: undefined };
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      for (const line of chunk.split("\n\n")) {
        if (line.startsWith("data: ")) {
          const payload = line.slice(6);
          try {
            const { content } = JSON.parse(payload);
            if (content) assistant += content;
          } catch {}
        }
      }
      useEditorStore.setState({}); // trigger re-render via store noop
    }
    setMessages((m) => [...m, { role: "assistant", content: assistant }]);
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="flex-1 overflow-auto p-3 space-y-3 text-sm">
        {messages.map((m, i) => (
          <div key={i} className="whitespace-pre-wrap">
            <span className="font-medium mr-1">{m.role === "user" ? "You:" : "AI:"}</span>
            {m.content}
          </div>
        ))}
      </div>
      <div className="p-2 border-t border-zinc-200 dark:border-zinc-800 flex items-center gap-2">
        <input
          className="flex-1 px-2 py-1 text-sm border rounded bg-transparent"
          placeholder="Ask about the current file..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <button className="px-2 py-1 text-xs border rounded flex items-center gap-1" onClick={() => void send()}>
          <Plus size={14} /> Send
        </button>
      </div>
    </div>
  );
}
