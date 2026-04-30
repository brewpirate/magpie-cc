import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Terminal } from "xterm";
import { FitAddon } from "xterm-addon-fit";
import { ClipboardAddon } from "@xterm/addon-clipboard";
import "xterm/css/xterm.css";
import "./terminal.css";

export const Route = createFileRoute("/terminal")({
  component: TerminalPage,
  validateSearch: (s: Record<string, unknown>) => ({
    cmd: typeof s.cmd === "string" ? s.cmd : undefined,
  }),
});

interface ProjectListItem {
  cwd: string;
  session_count: number;
  last_active: string | null;
}

function shortenPath(cwd: string): string {
  // Strip /home/<user> or /Users/<user> → ~ for display
  return cwd.replace(/^\/Users\/[^/]+/, "~").replace(/^\/home\/[^/]+/, "~");
}

function shellQuote(s: string): string {
  // Single-quote and escape any embedded single quotes
  return `'${s.replace(/'/g, "'\\''")}'`;
}

// Linear / Vercel style 16-color ANSI palette tuned to xterm
const ANSI_THEME = {
  background: "#0a0a0f",
  foreground: "#e8e8f0",
  cursor: "#4d7cff",
  cursorAccent: "#0a0a0f",
  selectionBackground: "#3d3d5c",
  selectionForeground: "#ffffff",
  black: "#1a1a27",
  red: "#ef4444",
  green: "#10b981",
  yellow: "#f59e0b",
  blue: "#4d7cff",
  magenta: "#8b5cf6",
  cyan: "#06b6d4",
  white: "#e8e8f0",
  brightBlack: "#5a5a70",
  brightRed: "#f87171",
  brightGreen: "#34d399",
  brightYellow: "#fbbf24",
  brightBlue: "#60a5fa",
  brightMagenta: "#a78bfa",
  brightCyan: "#22d3ee",
  brightWhite: "#ffffff",
};

function TerminalPage() {
  const containerRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const { cmd } = Route.useSearch();
  const [selectedCwd, setSelectedCwd] = useState<string>("");

  const { data: projectData } = useQuery({
    queryKey: ["projects-list"],
    queryFn: () => fetch("/api/sessions/projects/list").then(r => r.json()) as Promise<{ projects: ProjectListItem[] }>,
    staleTime: 60_000,
  });
  const projects = projectData?.projects ?? [];

  function sendCdToProject(targetCwd: string) {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || !targetCwd) return;
    ws.send(JSON.stringify({ type: "input", data: `cd ${shellQuote(targetCwd)} && claude\r` }));
    setSelectedCwd(targetCwd);
  }

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const term = new Terminal({
      cursorBlink: true,
      fontFamily: "'JetBrainsMono Nerd Font', 'JetBrains Mono', 'MesloLGS NF', ui-monospace, monospace",
      fontSize: 13,
      lineHeight: 1.2,
      letterSpacing: 0,
      allowProposedApi: true,
      allowTransparency: false,
      scrollback: 5000,
      windowsMode: false,
      macOptionIsMeta: true,
      theme: ANSI_THEME,
    });

    const fit = new FitAddon();
    const clipboard = new ClipboardAddon();
    term.loadAddon(fit);
    term.loadAddon(clipboard);
    term.open(el);
    el.classList.add("xterm-host");
    fit.fit();

    const wsUrl = `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}/ws/terminal`;
    const ws = new WebSocket(wsUrl);
    ws.binaryType = "arraybuffer";
    wsRef.current = ws;

    ws.addEventListener("open", () => {
      ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }));
      // Autorun ?cmd=… after a brief delay so the shell prompt is up
      if (cmd) {
        setTimeout(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "input", data: cmd + "\r" }));
          }
        }, 150);
      }
    });

    ws.addEventListener("message", (ev) => {
      const data = typeof ev.data === "string"
        ? ev.data
        : new TextDecoder().decode(new Uint8Array(ev.data as ArrayBuffer));
      term.write(data);
    });

    ws.addEventListener("close", (ev) => {
      term.write(`\r\n\x1b[31m[connection closed: ${ev.reason || ev.code}]\x1b[0m\r\n`);
    });

    const onData = term.onData((data) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "input", data }));
      }
    });

    const onResize = term.onResize(({ cols, rows }) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "resize", cols, rows }));
      }
    });

    const handleResize = () => fit.fit();
    window.addEventListener("resize", handleResize);

    // Focus the terminal so keystrokes go to it immediately
    term.focus();

    return () => {
      window.removeEventListener("resize", handleResize);
      onData.dispose();
      onResize.dispose();
      try { ws.close(); } catch { /* ignore */ }
      wsRef.current = null;
      term.dispose();
    };
  }, [cmd]);

  return (
    <div className="flex flex-col h-screen bg-[#0a0a0f]">
      <div className="px-4 py-2 border-b border-[#2a2a3d] text-xs font-mono text-[#8888a0] flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span>Terminal</span>
          <span className="text-[#5a5a70]">·</span>
          <label className="flex items-center gap-2">
            <span className="text-[#5a5a70]">start claude in:</span>
            <select
              value={selectedCwd}
              onChange={(e) => sendCdToProject(e.target.value)}
              className="bg-[#12121a] border border-[#2a2a3d] rounded px-2 py-1 text-xs font-mono text-[#e8e8f0] hover:border-[#3d3d5c] focus:border-[#4d7cff] focus:outline-none min-w-[260px] cursor-pointer"
              disabled={projects.length === 0}
            >
              <option value="">— pick a project —</option>
              {projects.map((p) => (
                <option key={p.cwd} value={p.cwd} title={p.cwd}>
                  {shortenPath(p.cwd)} ({p.session_count})
                </option>
              ))}
            </select>
          </label>
        </div>
        <span className="text-[#5a5a70]">⌘C / ⌘V to copy / paste · OSC 52 supported</span>
      </div>
      <div ref={containerRef} className="flex-1 p-2 overflow-hidden" />
    </div>
  );
}
