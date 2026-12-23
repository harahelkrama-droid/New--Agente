import { useState, useEffect } from "react";
import {
  RefreshCw,
  Download,
  Copy,
  Check,
  ExternalLink,
  FolderArchive,
  FileCode2,
  Loader2,
  MessageSquare,
} from "lucide-react";
import type {
  GitHubConfig,
  GitHubWorkflowRun,
  RepoFileEntry,
  TarefaAtualPayload,
} from "../types";
import {
  downloadTextFile,
  fetchTarefaFromGitHub,
  fetchWorkflowRuns,
  isGitHubConnected,
} from "../lib/github";

interface StatusAndRepoPanelProps {
  githubConfig: GitHubConfig;
  lastLocalTask: TarefaAtualPayload | null;
  onNotify: (msg: string) => void;
}

const SECRETS_DOCS = [
  {
    name: "GEMINI_API_KEY",
    source: "Google AI Studio → Get API key (plano gratuito)",
    usage: "Roteiro, título, gancho, legenda, hashtags e resposta de comentários.",
  },
  {
    name: "YT_TOKEN_JSON",
    source: "Google Cloud Console → YouTube Data API v3 (OAuth Desktop)",
    usage: "Publicação automática no YouTube (Shorts/Longo) e leitura de comentários.",
  },
  {
    name: "IG_ACCESS_TOKEN",
    source: "Meta for Developers → Graph API Long-Lived Token",
    usage: "Upload de Reels/Vídeos e resposta automática de comentários no Instagram.",
  },
  {
    name: "IG_ACCOUNT_ID",
    source: "GET /me/accounts?fields=instagram_business_account",
    usage: "Identificador numérico da conta profissional (Creator/Business).",
  },
  {
    name: "HF_SPACE_URL",
    source: "Hugging Face Spaces → URL pública .hf.space (CPU basic free)",
    usage: "Endpoint FastAPI que acorda sob demanda para gerar PNG e MP4.",
  },
  {
    name: "SPACE_API_TOKEN",
    source: "Opcional — senha Bearer definida nos Secrets do Space",
    usage: "Protege /gerar-imagem e /gerar-video contra chamadas não autorizadas.",
  },
];

export function StatusAndRepoPanel({
  githubConfig,
  lastLocalTask,
  onNotify,
}: StatusAndRepoPanelProps) {
  const [remoteTask, setRemoteTask] = useState<TarefaAtualPayload | null>(null);
  const [runs, setRuns] = useState<GitHubWorkflowRun[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  const [repoFiles, setRepoFiles] = useState<RepoFileEntry[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>("README.md");
  const [loadingFiles, setLoadingFiles] = useState(true);
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  const [commentText, setCommentText] = useState(
    "Muito bom esse vídeo! Qual ferramenta você recomenda para quem está começando hoje?"
  );
  const [commentPlatform, setCommentPlatform] = useState<"YouTube" | "Instagram">("YouTube");
  const [replyPreview, setReplyPreview] = useState<string | null>(null);
  const [replyLoading, setReplyLoading] = useState(false);

  const connected = isGitHubConnected(githubConfig);

  useEffect(() => {
    let active = true;
    async function loadRepo() {
      try {
        const resp = await fetch("/api/repo/files");
        const data = (await resp.json()) as { files?: RepoFileEntry[] };
        if (active && data.files) {
          setRepoFiles(data.files);
          if (data.files.some((f) => f.path === "README.md")) {
            setSelectedPath("README.md");
          } else if (data.files[0]) {
            setSelectedPath(data.files[0].path);
          }
        }
      } finally {
        if (active) setLoadingFiles(false);
      }
    }
    loadRepo();
    return () => {
      active = false;
    };
  }, []);

  async function syncFromGitHub() {
    if (!connected) {
      setSyncError("Conecte seu repositório GitHub na barra lateral para sincronizar.");
      return;
    }
    setSyncing(true);
    setSyncError(null);
    try {
      const [taskData, runsData] = await Promise.all([
        fetchTarefaFromGitHub(githubConfig),
        fetchWorkflowRuns(githubConfig),
      ]);
      setRemoteTask(taskData);
      setRuns(runsData);
      onNotify("Fila e execuções atualizadas do GitHub.");
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : "Erro ao consultar GitHub API.");
    } finally {
      setSyncing(false);
    }
  }

  async function testCommentReply(e: React.FormEvent) {
    e.preventDefault();
    if (!commentText.trim() || replyLoading) return;
    setReplyLoading(true);
    setReplyPreview(null);
    try {
      const resp = await fetch("/api/comments/reply-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          comentario: commentText.trim(),
          plataforma: commentPlatform,
          autor: "Seguidor",
        }),
      });
      const data = (await resp.json()) as { reply?: string; error?: string };
      if (!resp.ok || !data.reply) {
        throw new Error(data.error || "Não foi possível simular a resposta.");
      }
      setReplyPreview(data.reply);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Erro ao gerar resposta.");
    } finally {
      setReplyLoading(false);
    }
  }

  function handleCopyFile(file: RepoFileEntry) {
    navigator.clipboard.writeText(file.content);
    setCopiedPath(file.path);
    onNotify(`Conteúdo de ${file.path} copiado.`);
    setTimeout(() => setCopiedPath(null), 1800);
  }

  const activeFile = repoFiles.find((f) => f.path === selectedPath) || repoFiles[0] || null;
  const displayedTask = remoteTask || lastLocalTask;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-8 p-6 lg:p-8">
      {/* Cabeçalho */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900">
            Status, Publicação e Arquivos do Repositório
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Acompanhe `pedidos/tarefa_atual.json`, teste respostas automáticas e baixe todos os arquivos prontos para GitHub Pages, Actions e Hugging Face Spaces.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={syncFromGitHub}
            disabled={syncing}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
            Atualizar do GitHub
          </button>
          <a
            href="/api/repo/download-zip"
            download="estudio-fluxo-repositorio.zip"
            className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
          >
            <FolderArchive className="h-3.5 w-3.5" />
            Baixar repositório (.zip)
          </a>
        </div>
      </div>

      {/* Fila atual + Execuções */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="flex flex-col rounded-xl border border-slate-200 bg-white lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-slate-900">
              Fila atual (pedidos/tarefa_atual.json)
            </h3>
            <span className="text-xs text-slate-500">
              {remoteTask ? "Sincronizado do GitHub" : lastLocalTask ? "Rascunho local" : "Aguardando tarefa"}
            </span>
          </div>
          <div className="p-5">
            {syncError && (
              <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                {syncError}
              </div>
            )}
            {displayedTask ? (
              <pre className="max-h-72 overflow-auto rounded-lg bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
                {JSON.stringify(displayedTask, null, 2)}
              </pre>
            ) : (
              <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-5 py-10 text-center text-sm text-slate-500">
                Nenhuma tarefa enviada ainda. Use o Gerador de Vídeo ou Gerador de Imagem para gravar o primeiro pedido.
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col rounded-xl border border-slate-200 bg-white lg:col-span-5">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h3 className="text-sm font-semibold text-slate-900">Execuções do GitHub Actions</h3>
            <span className="text-xs text-slate-500 tabular-nums">cron 30 min</span>
          </div>
          <div className="flex-1 p-5">
            {!connected ? (
              <p className="text-sm leading-relaxed text-slate-600">
                Informe dono, repositório e Personal Access Token na barra lateral para consultar o histórico real de execuções de `.github/workflows/automacao.yml`.
              </p>
            ) : runs.length === 0 ? (
              <p className="text-sm text-slate-500">
                Clique em "Atualizar do GitHub" para carregar as execuções mais recentes.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {runs.map((run) => (
                  <div
                    key={run.id}
                    className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-slate-900">
                        {run.display_title}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
                        {run.event} · {run.conclusion || run.status}
                      </div>
                    </div>
                    <a
                      href={run.html_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
                    >
                      Logs
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Explorador Completo dos Arquivos de Produção */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Arquivos prontos para produção ({repoFiles.length})
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Estrutura exata para subir no GitHub e no Hugging Face Spaces, sem trechos resumidos ou TODOs.
            </p>
          </div>
          {activeFile && (
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => handleCopyFile(activeFile)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                {copiedPath === activeFile.path ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedPath === activeFile.path ? "Copiado" : "Copiar arquivo"}
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile(
                    activeFile.path.split("/").pop() || activeFile.path,
                    activeFile.content,
                    "text/plain;charset=utf-8"
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Baixar
              </button>
            </div>
          )}
        </div>

        <div className="grid min-h-[420px] grid-cols-1 lg:grid-cols-12">
          <div className="border-b border-slate-200 bg-slate-50/70 p-3 lg:col-span-4 lg:border-r lg:border-b-0">
            {loadingFiles ? (
              <div className="flex items-center gap-2 p-3 text-xs text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Carregando árvore do projeto...
              </div>
            ) : (
              <div className="space-y-1">
                {repoFiles.map((file) => {
                  const selected = file.path === activeFile?.path;
                  return (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => setSelectedPath(file.path)}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                        selected
                          ? "bg-blue-50 font-semibold text-blue-800"
                          : "text-slate-700 hover:bg-white"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <FileCode2 className="h-3.5 w-3.5 shrink-0 opacity-70" />
                        <span className="truncate font-mono">{file.path}</span>
                      </span>
                      <span className="shrink-0 text-[11px] text-slate-400 tabular-nums">
                        {(file.size / 1024).toFixed(1)} KB
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="overflow-auto bg-slate-950 p-5 lg:col-span-8">
            {activeFile ? (
              <pre className="font-mono text-xs leading-relaxed text-slate-100 whitespace-pre">
                {activeFile.content}
              </pre>
            ) : null}
          </div>
        </div>
      </section>

      {/* Guia de Secrets + Testador de resposta automática de comentários */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-7">
          <div className="border-b border-slate-200 px-5 py-4">
            <h3 className="text-sm font-semibold text-slate-900">
              Secrets necessários no GitHub Actions
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Cadastre em Settings → Secrets and variables → Actions no seu repositório.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-5 py-3 font-medium">Secret</th>
                  <th className="px-5 py-3 font-medium">Origem gratuita</th>
                  <th className="px-5 py-3 font-medium">Finalidade</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {SECRETS_DOCS.map((item) => (
                  <tr key={item.name}>
                    <td className="px-5 py-3 font-mono font-medium text-slate-900 whitespace-nowrap">
                      {item.name}
                    </td>
                    <td className="px-5 py-3 text-slate-600">{item.source}</td>
                    <td className="px-5 py-3 text-slate-600">{item.usage}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="flex flex-col rounded-xl border border-slate-200 bg-white lg:col-span-5">
          <div className="border-b border-slate-200 px-5 py-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <MessageSquare className="h-4 w-4 text-blue-700" />
              Testar resposta automática
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Prévia real do comportamento do robô a cada 30 minutos no YouTube e Instagram.
            </p>
          </div>
          <form onSubmit={testCommentReply} className="flex flex-1 flex-col gap-3 p-5">
            <div className="flex gap-1 rounded-lg bg-slate-100 p-1">
              {(["YouTube", "Instagram"] as const).map((plat) => (
                <button
                  key={plat}
                  type="button"
                  onClick={() => setCommentPlatform(plat)}
                  className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-colors ${
                    commentPlatform === plat
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {plat}
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
            <button
              type="submit"
              disabled={replyLoading || !commentText.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {replyLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Gerar resposta do bot
            </button>

            {replyPreview && (
              <div className="mt-1 rounded-lg border border-blue-100 bg-blue-50/70 p-3.5 text-sm leading-relaxed text-slate-900">
                <div className="mb-1 text-[11px] font-medium text-blue-800">
                  Resposta gerada ({commentPlatform})
                </div>
                {replyPreview}
              </div>
            )}
          </form>
        </section>
      </div>
    </div>
  );
}
