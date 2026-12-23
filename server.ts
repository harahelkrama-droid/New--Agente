import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import JSZip from "jszip";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";
const REPO_TEMPLATE_DIR = path.resolve(__dirname, "repo_template");
const GEMINI_MODEL = "gemini-helium";

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

function ensureApiKey(): string | null {
  if (!process.env.GEMINI_API_KEY) {
    return "GEMINI_API_KEY não está configurada no ambiente do servidor. Verifique o painel Settings > Secrets.";
  }
  return null;
}

function getFriendlyError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes("PERMISSION_DENIED") || raw.includes("API_KEY_INVALID") || raw.includes("403")) {
    return {
      status: 403,
      message: "Chave da API inválida ou sem permissão. Confira a configuração em Settings > Secrets.",
    };
  }
  if (raw.includes("RESOURCE_EXHAUSTED") || raw.includes("429")) {
    return {
      status: 429,
      message: "Limite de requisições atingido temporariamente. Aguarde alguns instantes e tente novamente.",
    };
  }
  return { status: 500, message: raw || "Erro interno ao consultar o modelo." };
}

function detectLanguage(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".py") return "python";
  if (ext === ".yml" || ext === ".yaml") return "yaml";
  if (ext === ".json") return "json";
  if (ext === ".html") return "html";
  if (ext === ".css") return "css";
  if (ext === ".js") return "javascript";
  if (ext === ".md") return "markdown";
  if (path.basename(filePath) === "Dockerfile") return "dockerfile";
  return "text";
}

function collectTemplateFiles(dir: string, baseDir: string): Array<{
  path: string;
  size: number;
  content: string;
  language: string;
}> {
  const results: Array<{ path: string; size: number; content: string; language: string }> = [];
  if (!fs.existsSync(dir)) return results;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTemplateFiles(full, baseDir));
    } else {
      const rel = path.relative(baseDir, full).replace(/\\/g, "/");
      const content = fs.readFileSync(full, "utf-8");
      results.push({
        path: rel,
        size: Buffer.byteLength(content, "utf-8"),
        content,
        language: detectLanguage(rel),
      });
    }
  }
  return results.sort((a, b) => a.path.localeCompare(b.path));
}

function extractSvgMarkup(raw: string): string {
  const cleaned = raw
    .replace(/```(?:svg|xml|html)?\s*/gi, "")
    .replace(/```/g, "")
    .trim();
  const match = cleaned.match(/<svg[\s\S]*<\/svg>/i);
  if (!match) {
    throw new Error("O modelo não retornou um bloco <svg> válido.");
  }
  return match[0];
}

const app = express();
app.use(express.json({ limit: "2mb" }));

// Chat de IA — ideias, roteiros e estratégia de conteúdo
app.post("/api/chat", async (req, res) => {
  const keyErr = ensureApiKey();
  if (keyErr) return res.status(503).json({ error: keyErr });

  try {
    const { messages } = req.body as {
      messages?: Array<{ role: "user" | "assistant"; text: string }>;
    };
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "Envie pelo menos uma mensagem." });
    }

    const sanitized = messages.slice(-16).map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      text: String(m.text || "").slice(0, 4000),
    }));

    const lastMsg = sanitized[sanitized.length - 1];
    if (!lastMsg || !lastMsg.text.trim()) {
      return res.status(400).json({ error: "Mensagem vazia." });
    }

    const historyText = sanitized
      .slice(0, -1)
      .map((m) => `${m.role === "model" ? "Assistente" : "Usuário"}: ${m.text}`)
      .join("\n\n");

    const inputPrompt = historyText
      ? `Histórico da conversa:\n${historyText}\n\nNova mensagem do usuário:\n${lastMsg.text}`
      : lastMsg.text;

    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      input: inputPrompt,
      system_instruction:
        "Você é um estrategista sênior de conteúdo digital e automação criativa falando em português do Brasil. Ajude o usuário a criar ideias de vídeos curtos (9:16 Reels/Shorts), vídeos longos (16:9 YouTube), artes em camadas e ganchos virais com clareza, objetividade e tom profissional.",
      store: false,
    });

    const reply = interaction.output_text?.trim();
    if (!reply) {
      return res.status(502).json({ error: "Resposta vazia do modelo. Tente reformular a pergunta." });
    }
    return res.json({ reply });
  } catch (err) {
    const { status, message } = getFriendlyError(err);
    return res.status(status).json({ error: message });
  }
});

// Gerador de camadas SVG editáveis (usa gemini-helium sem exigir chave paga)
app.post("/api/svg/generate", async (req, res) => {
  const keyErr = ensureApiKey();
  if (keyErr) return res.status(503).json({ error: keyErr });

  try {
    const { prompt, aspectRatio, palette } = req.body as {
      prompt?: string;
      aspectRatio?: "1:1" | "9:16" | "16:9";
      palette?: string;
    };
    const cleanPrompt = String(prompt || "").trim().slice(0, 1200);
    if (!cleanPrompt) {
      return res.status(400).json({ error: "Descreva a arte que você deseja gerar." });
    }

    const viewBox =
      aspectRatio === "9:16"
        ? "0 0 720 1280"
        : aspectRatio === "16:9"
          ? "0 0 1280 720"
          : "0 0 1000 1000";

    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      input: `Crie uma ilustração vetorial SVG profissional, limpa e editável em camadas para: "${cleanPrompt}".
Dimensões obrigatórias: viewBox="${viewBox}" com xmlns="http://www.w3.org/2000/svg".
Paleta sugerida: ${palette || "slate profundo #0F172A, azul cobalto #2563EB, cinza claro #F1F5F9, branco #FFFFFF, detalhe âmbar #F59E0B"}.

Regras obrigatórias de estrutura:
1. Retorne APENAS o código <svg ...>...</svg> puro, sem explicações e sem blocos markdown.
2. Organize o conteúdo em EXATAMENTE 4 ou 5 grupos top-level <g id="..." data-layer-name="..."> com nomes claros em português (ex: id="layer-fundo" data-layer-name="Fundo", id="layer-formas" data-layer-name="Geometria Principal", id="layer-destaque" data-layer-name="Ilustração Central", id="layer-tipografia" data-layer-name="Textos", id="layer-detalhes" data-layer-name="Detalhes").
3. Inclua pelo menos 2 elementos <text> legíveis em português (título e subtítulo) dentro da camada de textos, com fontes sans-serif limpas.
4. Use formas vetoriais ricas (<rect>, <circle>, <ellipse>, <path>, <polygon>, <linearGradient> em <defs>) bem proporcionadas ao viewBox.
5. PROIBIDO usar <script>, <foreignObject>, atributos on* ou URLs externas.`,
      system_instruction:
        "Você é um designer gráfico vetorial sênior especializado em arquivos SVG limpos, bem proporcionados e editáveis em camadas. Responda exclusivamente com código SVG válido.",
      store: false,
    });

    const raw = interaction.output_text || "";
    const svg = extractSvgMarkup(raw);
    return res.json({ svg, engine: GEMINI_MODEL, viewBox });
  } catch (err) {
    const { status, message } = getFriendlyError(err);
    return res.status(status).json({ error: message });
  }
});

// Planejador editorial de vídeo (roteiro + título + gancho + legenda + hashtags)
app.post("/api/video/plan", async (req, res) => {
  const keyErr = ensureApiKey();
  if (keyErr) return res.status(503).json({ error: keyErr });

  try {
    const { tema, instrucoes, formato } = req.body as {
      tema?: string;
      instrucoes?: string;
      formato?: "curto" | "longo";
    };
    const cleanTema = String(tema || "").trim().slice(0, 500);
    if (!cleanTema) {
      return res.status(400).json({ error: "Informe o tema do vídeo." });
    }
    const fmt = formato === "longo" ? "longo" : "curto";
    const regraFormato =
      fmt === "curto"
        ? "Vídeo Curto vertical (9:16, Reels/Shorts, 40 a 55 segundos, 4 a 5 cenas rápidas e diretas)."
        : "Vídeo Longo horizontal (16:9, YouTube, 3 a 5 minutos, 7 a 9 cenas completas com introdução, desenvolvimento e conclusão).";

    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      input: `Crie o planejamento completo e o roteiro pronto para automação de vídeo em português do Brasil.
Formato: ${regraFormato}
Tema: ${cleanTema}
Instruções extras: ${String(instrucoes || "Nenhuma").slice(0, 600)}

Regras:
- "titulo": magnético, claro, sem exageros artificiais (máx. 85 caracteres).
- "gancho": frase de abertura para os primeiros 3 segundos.
- "legenda": texto persuasivo focado em reter seguidores antigos, atrair público novo e incentivar comentários.
- "hashtags": 8 a 10 hashtags estratégicas.
- "cenas": cada cena deve ter "narracao" (fala natural para edge-tts em PT-BR), "prompt_visual" (descrição fotorrealista em inglês sem texto na imagem) e "duracao_minima" (em segundos).`,
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            titulo: { type: "string" },
            gancho: { type: "string" },
            legenda: { type: "string" },
            hashtags: { type: "array", items: { type: "string" } },
            cenas: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  narracao: { type: "string" },
                  prompt_visual: { type: "string" },
                  duracao_minima: { type: "number" },
                },
                required: ["narracao", "prompt_visual", "duracao_minima"],
              },
            },
          },
          required: ["titulo", "gancho", "legenda", "hashtags", "cenas"],
        },
      },
    });

    const jsonStr = interaction.output_text?.trim();
    if (!jsonStr) {
      return res.status(502).json({ error: "O modelo não retornou o roteiro estruturado." });
    }
    const plan = JSON.parse(jsonStr);
    return res.json({ plan, formato: fmt });
  } catch (err) {
    const { status, message } = getFriendlyError(err);
    return res.status(status).json({ error: message });
  }
});

// Simulador real de resposta automática de comentários (mesmo prompt do bot_principal.py)
app.post("/api/comments/reply-preview", async (req, res) => {
  const keyErr = ensureApiKey();
  if (keyErr) return res.status(503).json({ error: keyErr });

  try {
    const { comentario, plataforma, autor } = req.body as {
      comentario?: string;
      plataforma?: string;
      autor?: string;
    };
    const cleanComment = String(comentario || "").trim().slice(0, 600);
    if (!cleanComment) {
      return res.status(400).json({ error: "Digite um comentário para testar a resposta." });
    }
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      input: `Você gerencia a comunidade de um canal criativo no ${plataforma === "Instagram" ? "Instagram" : "YouTube"}.
Responda ao comentário abaixo em português do Brasil com tom amigável, autêntico, engajador e que incentive o usuário a continuar conversando (máximo 2 frases curtas, sem hashtags).
Autor: ${String(autor || "Seguidor").slice(0, 80)}
Comentário: "${cleanComment}"`,
      store: false,
    });
    const reply = interaction.output_text?.trim();
    if (!reply) {
      return res.status(502).json({ error: "Resposta vazia do modelo." });
    }
    return res.json({ reply });
  } catch (err) {
    const { status, message } = getFriendlyError(err);
    return res.status(status).json({ error: message });
  }
});

// Listagem dos arquivos completos do pacote de repositório
app.get("/api/repo/files", (_req, res) => {
  try {
    const files = collectTemplateFiles(REPO_TEMPLATE_DIR, REPO_TEMPLATE_DIR);
    return res.json({ files });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Erro ao ler arquivos do repositório.";
    return res.status(500).json({ error: msg });
  }
});

// Download do pacote completo em ZIP preservando exatamente a árvore de pastas
app.get("/api/repo/download-zip", async (_req, res) => {
  try {
    const files = collectTemplateFiles(REPO_TEMPLATE_DIR, REPO_TEMPLATE_DIR);
    const zip = new JSZip();
    for (const file of files) {
      zip.file(file.path, file.content);
    }
    const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", 'attachment; filename="estudio-fluxo-repositorio.zip"');
    return res.send(buffer);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Erro ao empacotar ZIP.";
    return res.status(500).json({ error: msg });
  }
});

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Estúdio Fluxo servidor ativo na porta ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Falha ao iniciar servidor:", err);
  process.exit(1);
});
