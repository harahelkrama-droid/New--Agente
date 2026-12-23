import { useState, useEffect } from "react";
import { Loader2, Send, Download, ArrowLeft, Film, Clock } from "lucide-react";
import type { GitHubConfig, TarefaAtualPayload, VideoFormat, VideoPlan } from "../types";
import {
  commitTarefaToGitHub,
  downloadTextFile,
  isGitHubConnected,
  saveLastLocalTask,
} from "../lib/github";

interface VideoPanelProps {
  initialTopic?: string;
  githubConfig: GitHubConfig;
  onNotify: (msg: string) => void;
  onTaskQueued: (task: TarefaAtualPayload) => void;
}

const SHORT_COVER = "/src/assets/images/short_video_preview_1797983996774.jpg";
const LONG_COVER = "/src/assets/images/long_video_preview_1797983998257.jpg";

export function VideoPanel({
  initialTopic = "",
  githubConfig,
  onNotify,
  onTaskQueued,
}: VideoPanelProps) {
  // Começa sempre em null para perguntar obrigatoriamente ao selecionar o modo
  const [selectedFormat, setSelectedFormat] = useState<VideoFormat | null>(null);
  const [tema, setTema] = useState(
    initialTopic || "Como organizar uma rotina de criação de conteúdo com automação gratuita"
  );
  const [instrucoes, setInstrucoes] = useState(
    "Linguagem clara e direta, com exemplos práticos e chamada final para comentários."
  );
  const [vozTts, setVozTts] = useState("pt-BR-FranciscaNeural");
  const [estiloVisual, setEstiloVisual] = useState(
    "editorial cinematográfico, luz natural, composição limpa"
  );
  const [publicarYoutube, setPublicarYoutube] = useState(true);
  const [publicarInstagram, setPublicarInstagram] = useState(true);
  const [plan, setPlan] = useState<VideoPlan | null>(null);
  const [planning, setPlanning] = useState(false);
  const [queueing, setQueueing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialTopic) setTema(initialTopic);
  }, [initialTopic]);

  async function handleGeneratePlan(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedFormat || !tema.trim() || planning) return;
    setPlanning(true);
    setError(null);

    try {
      const resp = await fetch("/api/video/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tema: tema.trim(),
          instrucoes: instrucoes.trim(),
          formato: selectedFormat,
        }),
      });
      const data = (await resp.json()) as { plan?: VideoPlan; error?: string };
      if (!resp.ok || !data.plan) {
        throw new Error(data.error || "Não foi possível gerar o roteiro agora.");
      }
      setPlan(data.plan);
      onNotify("Roteiro e pacote editorial prontos para revisão.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao gerar roteiro.");
    } finally {
      setPlanning(false);
    }
  }

  function buildPayload(): TarefaAtualPayload {
    const now = new Date().toISOString();
    const fmt = selectedFormat || "curto";
    return {
      id: `vid-${Date.now()}`,
      status: "pendente",
      tipo: "video",
      formato: fmt,
      proporcao: fmt === "curto" ? "9:16" : "16:9",
      duracao_alvo_segundos: fmt === "curto" ? 45 : 240,
      tema: tema.trim(),
      instrucoes: instrucoes.trim(),
      voz_tts: vozTts,
      estilo_visual: estiloVisual.trim(),
      publicar_youtube: publicarYoutube,
      publicar_instagram: publicarInstagram,
      roteiro: plan?.cenas || [],
      seo: plan
        ? {
            titulo: plan.titulo,
            gancho: plan.gancho,
            legenda: plan.legenda,
            hashtags: plan.hashtags,
          }
        : undefined,
      criado_em: now,
      atualizado_em: now,
    };
  }

  async function handleSendToQueue() {
    if (!selectedFormat || !tema.trim()) return;
    const payload = buildPayload();

    if (!isGitHubConnected(githubConfig)) {
      saveLastLocalTask(payload);
      onTaskQueued(payload);
      downloadTextFile("tarefa_atual.json", JSON.stringify(payload, null, 2));
      onNotify("GitHub não conectado: tarefa_atual.json baixado para envio manual.");
      return;
    }

    setQueueing(true);
    setError(null);
    try {
      await commitTarefaToGitHub(githubConfig, payload);
      onTaskQueued(payload);
      onNotify("Tarefa gravada em pedidos/tarefa_atual.json. O GitHub Actions foi acionado.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao gravar tarefa no GitHub.");
    } finally {
      setQueueing(false);
    }
  }

  // Etapa obrigatória de escolha de formato antes de qualquer geração
  if (!selectedFormat) {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-6 lg:p-10">
        <div className="border-b border-slate-200 pb-5">
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
            Você quer um Vídeo Curto [9:16 até 60s para Reels/Shorts] ou Vídeo Longo [16:9 roteirizado para YouTube]?
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Selecione o formato abaixo para ajustar automaticamente proporção, ritmo das cenas, legendas e configuração de publicação.
          </p>
        </div>

        <div className="grid grid-cols-1 items-stretch gap-6 md:grid-cols-2">
          {/* Opção 1: Vídeo Curto 9:16 */}
          <button
            type="button"
            onClick={() => {
              setSelectedFormat("curto");
              setPlan(null);
            }}
            className="group flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-left transition-colors hover:border-blue-600 focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <div className="relative h-72 w-full overflow-hidden bg-slate-900">
              <img
                src={SHORT_COVER}
                alt="Smartphone em tripé para gravação vertical 9:16"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover object-center transition-transform duration-300 group-hover:scale-[1.03]"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/25 to-transparent" />
              <div className="absolute right-5 bottom-4 left-5 text-white">
                <div className="text-xs font-medium text-slate-200 tabular-nums">
                  9:16 · Até 60 segundos · Reels e Shorts
                </div>
                <div className="mt-1 text-xl font-semibold tracking-tight">Vídeo Curto</div>
              </div>
            </div>
            <div className="flex flex-1 flex-col justify-between gap-4 p-5">
              <p className="text-sm leading-relaxed text-slate-600">
                Roteiro ágil com gancho nos 3 primeiros segundos, legendas dinâmicas na zona segura vertical e publicação automática como YouTube Shorts e Instagram Reels.
              </p>
              <span className="text-sm font-semibold text-blue-700 group-hover:underline">
                Escolher vídeo curto (9:16)
              </span>
            </div>
          </button>

          {/* Opção 2: Vídeo Longo 16:9 */}
          <button
            type="button"
            onClick={() => {
              setSelectedFormat("longo");
              setPlan(null);
            }}
            className="group flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-left transition-colors hover:border-blue-600 focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <div className="relative h-72 w-full overflow-hidden bg-slate-900">
              <img
                src={LONG_COVER}
                alt="Mesa de edição horizontal 16:9 para YouTube"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover object-center transition-transform duration-300 group-hover:scale-[1.03]"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/25 to-transparent" />
              <div className="absolute right-5 bottom-4 left-5 text-white">
                <div className="text-xs font-medium text-slate-200 tabular-nums">
                  16:9 · Roteirizado · YouTube horizontal
                </div>
                <div className="mt-1 text-xl font-semibold tracking-tight">Vídeo Longo</div>
              </div>
            </div>
            <div className="flex flex-1 flex-col justify-between gap-4 p-5">
              <p className="text-sm leading-relaxed text-slate-600">
                Estrutura completa com introdução, desenvolvimento em capítulos e conclusão, zoom suave em tela larga, narração PT-BR e legenda editorial otimizada.
              </p>
              <span className="text-sm font-semibold text-blue-700 group-hover:underline">
                Escolher vídeo longo (16:9)
              </span>
            </div>
          </button>
        </div>
      </div>
    );
  }

  const totalDuration = plan
    ? plan.cenas.reduce((acc, c) => acc + (Number(c.duracao_minima) || 4), 0)
    : 0;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-6 lg:p-8">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end">
        <div>
          <button
            type="button"
            onClick={() => {
              setSelectedFormat(null);
              setPlan(null);
              setError(null);
            }}
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Trocar formato de vídeo
          </button>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900">
            {selectedFormat === "curto"
              ? "Vídeo Curto — 9:16 para Reels e YouTube Shorts"
              : "Vídeo Longo — 16:9 roteirizado para YouTube"}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Gere o roteiro com título, gancho, legenda e hashtags otimizadas antes de enviar para o Hugging Face Spaces.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums">
          <Film className="h-4 w-4 text-slate-400" />
          <span>{selectedFormat === "curto" ? "720x1280 · 9:16" : "1280x720 · 16:9"}</span>
        </div>
      </div>

      <form
        onSubmit={handleGeneratePlan}
        className="space-y-5 rounded-xl border border-slate-200 bg-white p-6"
      >
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="lg:col-span-2">
            <label className="mb-1.5 block text-xs font-medium text-slate-700">
              Tema do vídeo
            </label>
            <input
              type="text"
              value={tema}
              onChange={(e) => setTema(e.target.value)}
              required
              placeholder="Ex: 5 atalhos de IA gratuitos que economizam horas na semana"
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
          </div>

          <div className="lg:col-span-2">
            <label className="mb-1.5 block text-xs font-medium text-slate-700">
              Direção editorial e tom
            </label>
            <textarea
              rows={2}
              value={instrucoes}
              onChange={(e) => setInstrucoes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700">
              Voz de narração gratuita (edge-tts)
            </label>
            <select
              value={vozTts}
              onChange={(e) => setVozTts(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
            >
              <option value="pt-BR-FranciscaNeural">Francisca — Feminina, PT-BR</option>
              <option value="pt-BR-AntonioNeural">Antônio — Masculina, PT-BR</option>
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700">
              Estilo visual das cenas
            </label>
            <input
              type="text"
              value={estiloVisual}
              onChange={(e) => setEstiloVisual(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
          </div>
        </div>

        <div className="flex flex-col justify-between gap-4 border-t border-slate-100 pt-4 sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-5 text-sm text-slate-700">
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={publicarYoutube}
                onChange={(e) => setPublicarYoutube(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              <span>
                YouTube {selectedFormat === "curto" ? "(Shorts)" : "(Longo)"}
              </span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={publicarInstagram}
                onChange={(e) => setPublicarInstagram(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              <span>Instagram {selectedFormat === "curto" ? "(Reels)" : "(Vídeo)"}</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={planning || !tema.trim()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              {planning ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {planning ? "Gerando roteiro..." : "Gerar roteiro com IA"}
            </button>
            <button
              type="button"
              onClick={handleSendToQueue}
              disabled={queueing || !tema.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
            >
              {queueing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Enviar para automação
            </button>
          </div>
        </div>
      </form>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Prévia estruturada do pacote editorial + cenas */}
      {plan && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-semibold text-slate-900">Pacote SEO e Publicação</h3>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile("tarefa_atual.json", JSON.stringify(buildPayload(), null, 2))
                }
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Baixar JSON
              </button>
            </div>

            <div>
              <div className="text-xs font-medium text-slate-500">Título magnético</div>
              <p className="mt-1 text-base font-semibold text-slate-900">{plan.titulo}</p>
            </div>

            <div>
              <div className="text-xs font-medium text-slate-500">Gancho (primeiros 3 segundos)</div>
              <p className="mt-1 text-sm text-slate-800">{plan.gancho}</p>
            </div>

            <div>
              <div className="text-xs font-medium text-slate-500">Legenda persuasiva</div>
              <p className="mt-1 text-sm leading-relaxed text-slate-700 whitespace-pre-wrap">
                {plan.legenda}
              </p>
            </div>

            <div>
              <div className="text-xs font-medium text-slate-500">Hashtags estratégicas</div>
              <p className="mt-1 font-mono text-xs leading-relaxed text-blue-700">
                {plan.hashtags.join(" ")}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Roteiro por cenas ({plan.cenas.length})
              </h3>
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 tabular-nums">
                <Clock className="h-3.5 w-3.5" />
                ~{Math.round(totalDuration)}s estimados
              </span>
            </div>

            <div className="divide-y divide-slate-100">
              {plan.cenas.map((cena, idx) => (
                <div key={idx} className="py-4 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="font-medium text-slate-800">
                      Cena {String(idx + 1).padStart(2, "0")}
                    </span>
                    <span className="tabular-nums">{cena.duracao_minima}s</span>
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-900">{cena.narracao}</p>
                  <p className="mt-1.5 font-mono text-xs text-slate-500">
                    Prompt visual: {cena.prompt_visual}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
