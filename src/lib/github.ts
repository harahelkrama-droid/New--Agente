import type { GitHubConfig, GitHubWorkflowRun, TarefaAtualPayload } from "../types";

const STORAGE_KEY = "estudio_fluxo_github_cfg_v1";
const LAST_TASK_KEY = "estudio_fluxo_last_task_v1";
export const TAREFA_PATH = "pedidos/tarefa_atual.json";

export function loadGitHubConfig(): GitHubConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { owner: "", repo: "", branch: "main", token: "" };
    const parsed = JSON.parse(raw) as Partial<GitHubConfig>;
    return {
      owner: parsed.owner || "",
      repo: parsed.repo || "",
      branch: parsed.branch || "main",
      token: parsed.token || "",
    };
  } catch {
    return { owner: "", repo: "", branch: "main", token: "" };
  }
}

export function saveGitHubConfig(cfg: GitHubConfig): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
}

export function isGitHubConnected(cfg: GitHubConfig): boolean {
  return Boolean(cfg.owner.trim() && cfg.repo.trim() && cfg.token.trim());
}

export function saveLastLocalTask(task: TarefaAtualPayload): void {
  localStorage.setItem(LAST_TASK_KEY, JSON.stringify(task));
}

export function loadLastLocalTask(): TarefaAtualPayload | null {
  try {
    const raw = localStorage.getItem(LAST_TASK_KEY);
    return raw ? (JSON.parse(raw) as TarefaAtualPayload) : null;
  } catch {
    return null;
  }
}

function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary);
}

function base64ToUtf8(b64: string): string {
  const binary = atob(b64.replace(/\n/g, ""));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

async function githubFetch<T>(
  cfg: GitHubConfig,
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  if (!isGitHubConnected(cfg)) {
    throw new Error("Conecte seu repositório GitHub na barra lateral para executar esta ação.");
  }
  const url = `https://api.github.com/repos/${cfg.owner.trim()}/${cfg.repo.trim()}${endpoint}`;
  const resp = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${cfg.token.trim()}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`GitHub API ${resp.status}: ${text.slice(0, 180)}`);
  }
  return (await resp.json()) as T;
}

export async function commitTarefaToGitHub(
  cfg: GitHubConfig,
  payload: TarefaAtualPayload
): Promise<{ commitUrl: string }> {
  const branch = cfg.branch.trim() || "main";
  let sha: string | undefined;

  try {
    const existing = await githubFetch<{ sha: string }>(
      cfg,
      `/contents/${TAREFA_PATH}?ref=${encodeURIComponent(branch)}`
    );
    sha = existing.sha;
  } catch {
    sha = undefined;
  }

  const content = utf8ToBase64(JSON.stringify(payload, null, 2) + "\n");
  const result = await githubFetch<{ commit?: { html_url?: string } }>(
    cfg,
    `/contents/${TAREFA_PATH}`,
    {
      method: "PUT",
      body: JSON.stringify({
        message: `chore(fila): nova tarefa ${payload.tipo} (${payload.id})`,
        content,
        branch,
        ...(sha ? { sha } : {}),
      }),
    }
  );

  saveLastLocalTask(payload);
  return { commitUrl: result.commit?.html_url || "" };
}

export async function fetchTarefaFromGitHub(
  cfg: GitHubConfig
): Promise<TarefaAtualPayload> {
  const branch = cfg.branch.trim() || "main";
  const file = await githubFetch<{ content: string }>(
    cfg,
    `/contents/${TAREFA_PATH}?ref=${encodeURIComponent(branch)}`
  );
  const decoded = base64ToUtf8(file.content);
  return JSON.parse(decoded) as TarefaAtualPayload;
}

export async function fetchWorkflowRuns(
  cfg: GitHubConfig
): Promise<GitHubWorkflowRun[]> {
  const data = await githubFetch<{ workflow_runs?: GitHubWorkflowRun[] }>(
    cfg,
    "/actions/runs?per_page=8"
  );
  return data.workflow_runs || [];
}

export function downloadTextFile(filename: string, content: string, mime = "application/json"): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
