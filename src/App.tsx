import { useState, useCallback } from "react";
import {
  MessageSquare,
  Layers,
  Film,
  Activity,
  Menu,
  X,
  FolderArchive,
  Check,
} from "lucide-react";
import type { GitHubConfig, StudioMode, TarefaAtualPayload } from "./types";
import {
  isGitHubConnected,
  loadGitHubConfig,
  loadLastLocalTask,
  saveGitHubConfig,
} from "./lib/github";
import { ChatPanel } from "./components/ChatPanel";
import { ImageLayerStudio } from "./components/ImageLayerStudio";
import { VideoPanel } from "./components/VideoPanel";
import { StatusAndRepoPanel } from "./components/StatusAndRepoPanel";

const NAV_ITEMS: Array<{ id: StudioMode; label: string; icon: typeof MessageSquare }> = [
  { id: "chat", label: "Chat de IA", icon: MessageSquare },
  { id: "imagem", label: "Gerador de Imagem", icon: Layers },
  { id: "video", label: "Gerador de Vídeo", icon: Film },
  { id: "status", label: "Status & Publicação", icon: Activity },
];

const MODE_HEADINGS: Record<StudioMode, string> = {
  chat: "Chat de IA",
  imagem: "Gerador de Imagem",
  video: "Gerador de Vídeo",
  status: "Status & Publicação Automática",
};

export default function App() {
  const [mode, setMode] = useState<StudioMode>("chat");
  const [videoVisitCount, setVideoVisitCount] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [githubConfig, setGithubConfig] = useState<GitHubConfig>(() => loadGitHubConfig());
  const [draftConfig, setDraftConfig] = useState<GitHubConfig>(() => loadGitHubConfig());
  const [lastLocalTask, setLastLocalTask] = useState<TarefaAtualPayload | null>(() =>
    loadLastLocalTask()
  );

  const [videoSeedTopic, setVideoSeedTopic] = useState("");
  const [imageSeedPrompt, setImageSeedPrompt] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [savedFlag, setSavedFlag] = useState(false);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((current) => (current === msg ? null : current));
    }, 3600);
  }, []);

  function switchMode(next: StudioMode) {
    setMode(next);
    if (next === "video") {
      // Força nova escolha obrigatória 9:16 vs 16:9 ao selecionar Gerador de Vídeo
      setVideoVisitCount((c) => c + 1);
    }
    setMobileMenuOpen(false);
  }

  function handleSaveGitHubConfig(e: React.FormEvent) {
    e.preventDefault();
    const clean: GitHubConfig = {
      owner: draftConfig.owner.trim(),
      repo: draftConfig.repo.trim(),
      branch: draftConfig.branch.trim() || "main",
      token: draftConfig.token.trim(),
    };
    saveGitHubConfig(clean);
    setGithubConfig(clean);
    setDraftConfig(clean);
    setSavedFlag(true);
    notify("Conexão GitHub salva apenas no localStorage do seu navegador.");
    setTimeout(() => setSavedFlag(false), 2000);
  }

  const connected = isGitHubConnected(githubConfig);

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between gap-6 p-5">
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Estúdio Fluxo
          </span>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Fechar menu"
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => switchMode(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? "bg-blue-50 text-blue-800"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? "text-blue-700" : "text-slate-400"}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Configuração GitHub PAT solicitada pelo usuário (somente localStorage no navegador) */}
      <form
        onSubmit={handleSaveGitHubConfig}
        className="space-y-3 border-t border-slate-200 pt-5"
      >
        <div>
          <h2 className="text-xs font-semibold text-slate-900">Conexão GitHub Pages</h2>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
            Token salvo exclusivamente no navegador para gravar em{" "}
            <span className="font-mono">pedidos/tarefa_atual.json</span>.
          </p>
        </div>

        <div className="space-y-2">
          <input
            type="text"
            value={draftConfig.owner}
            onChange={(e) => setDraftConfig((d) => ({ ...d, owner: e.target.value }))}
            placeholder="Usuário / organização"
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
          <input
            type="text"
            value={draftConfig.repo}
            onChange={(e) => setDraftConfig((d) => ({ ...d, repo: e.target.value }))}
            placeholder="Nome do repositório"
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
          <input
            type="text"
            value={draftConfig.branch}
            onChange={(e) => setDraftConfig((d) => ({ ...d, branch: e.target.value }))}
            placeholder="Branch (ex: main)"
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
          <input
            type="password"
            autoComplete="off"
            value={draftConfig.token}
            onChange={(e) => setDraftConfig((d) => ({ ...d, token: e.target.value }))}
            placeholder="GitHub Personal Access Token"
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
        </div>

        <button
          type="submit"
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50"
        >
          {savedFlag ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : null}
          {savedFlag ? "Salvo localmente" : "Salvar no navegador"}
        </button>
      </form>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Sidebar Desktop */}
      <aside className="hidden w-72 shrink-0 border-r border-slate-200 bg-white lg:block">
        <div className="sticky top-0 h-screen overflow-y-auto">{sidebarContent}</div>
      </aside>

      {/* Drawer Mobile */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 h-full w-72 max-w-[85vw] bg-white shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Área Principal */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-3.5 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir navegação"
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="truncate text-base font-semibold tracking-tight text-slate-900 whitespace-nowrap">
              {MODE_HEADINGS[mode]}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-4">
            <span className="hidden text-xs text-slate-500 whitespace-nowrap sm:inline">
              {connected
                ? `${githubConfig.owner}/${githubConfig.repo} · ${githubConfig.branch}`
                : "Modo local"}
            </span>
            <a
              href="/api/repo/download-zip"
              download="estudio-fluxo-repositorio.zip"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <FolderArchive className="h-3.5 w-3.5" />
              Baixar ZIP
            </a>
          </div>
        </header>

        <main className="flex-1">
          {mode === "chat" && (
            <ChatPanel
              onSendIdeaToVideo={(idea) => {
                setVideoSeedTopic(idea);
                switchMode("video");
              }}
              onSendIdeaToImage={(idea) => {
                setImageSeedPrompt(idea);
                switchMode("imagem");
              }}
            />
          )}

          {mode === "imagem" && (
            <ImageLayerStudio
              initialPrompt={imageSeedPrompt}
              githubConfig={githubConfig}
              onNotify={notify}
              onTaskQueued={(task) => setLastLocalTask(task)}
            />
          )}

          {mode === "video" && (
            <VideoPanel
              key={videoVisitCount}
              initialTopic={videoSeedTopic}
              githubConfig={githubConfig}
              onNotify={notify}
              onTaskQueued={(task) => setLastLocalTask(task)}
            />
          )}

          {mode === "status" && (
            <StatusAndRepoPanel
              githubConfig={githubConfig}
              lastLocalTask={lastLocalTask}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Toast discreto */}
      {toast && (
        <div
          role="status"
          className="fixed right-5 bottom-5 z-50 max-w-sm rounded-lg bg-slate-900 px-4 py-3 text-xs font-medium text-white shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
