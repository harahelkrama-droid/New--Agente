export type StudioMode = "chat" | "imagem" | "video" | "status";

export type VideoFormat = "curto" | "longo";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: string;
}

export interface VideoScene {
  narracao: string;
  prompt_visual: string;
  duracao_minima: number;
}

export interface VideoSeoPackage {
  titulo: string;
  gancho: string;
  legenda: string;
  hashtags: string[];
}

export interface VideoPlan extends VideoSeoPackage {
  cenas: VideoScene[];
}

export interface TarefaAtualPayload {
  id: string;
  status: "ocioso" | "pendente" | "processando" | "concluido" | "erro";
  tipo: "video" | "imagem";
  formato?: VideoFormat;
  proporcao?: "9:16" | "16:9" | "1:1";
  duracao_alvo_segundos?: number;
  largura?: number;
  altura?: number;
  tema: string;
  instrucoes?: string;
  voz_tts?: string;
  estilo_visual?: string;
  publicar_youtube?: boolean;
  publicar_instagram?: boolean;
  roteiro?: VideoScene[];
  seo?: VideoSeoPackage;
  criado_em: string;
  atualizado_em: string;
}

export interface GitHubConfig {
  owner: string;
  repo: string;
  branch: string;
  token: string;
}

export interface GitHubWorkflowRun {
  id: number;
  display_title: string;
  event: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  created_at: string;
}

export interface RepoFileEntry {
  path: string;
  size: number;
  content: string;
  language: string;
}
