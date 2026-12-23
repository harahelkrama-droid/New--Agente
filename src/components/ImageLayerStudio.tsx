import { useState, useEffect, useMemo, useRef } from "react";
import DOMPurify from "dompurify";
import {
  Eye,
  EyeOff,
  ArrowUp,
  ArrowDown,
  Download,
  Upload,
  Loader2,
  Send,
  RotateCcw,
} from "lucide-react";
import type { GitHubConfig, TarefaAtualPayload } from "../types";
import {
  commitTarefaToGitHub,
  downloadTextFile,
  isGitHubConnected,
  saveLastLocalTask,
} from "../lib/github";

interface LayerItem {
  index: number;
  id: string;
  name: string;
  visible: boolean;
}

interface TextItem {
  index: number;
  text: string;
}

interface ColorSwatch {
  color: string;
  count: number;
}

interface ImageLayerStudioProps {
  initialPrompt?: string;
  githubConfig: GitHubConfig;
  onNotify: (msg: string) => void;
  onTaskQueued: (task: TarefaAtualPayload) => void;
}

const STARTER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0F172A"/>
      <stop offset="100%" stop-color="#1E293B"/>
    </linearGradient>
    <linearGradient id="accentGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#2563EB"/>
      <stop offset="100%" stop-color="#1D4ED8"/>
    </linearGradient>
  </defs>
  <g id="layer-fundo" data-layer-name="Fundo">
    <rect x="0" y="0" width="1000" height="1000" fill="url(#bgGrad)"/>
    <rect x="64" y="64" width="872" height="872" rx="28" fill="none" stroke="#334155" stroke-width="2"/>
  </g>
  <g id="layer-geometria" data-layer-name="Geometria Principal">
    <circle cx="710" cy="300" r="190" fill="#1D4ED8" opacity="0.22"/>
    <circle cx="710" cy="300" r="110" fill="url(#accentGrad)"/>
    <rect x="130" y="610" width="740" height="180" rx="20" fill="#1E293B" stroke="#334155" stroke-width="2"/>
  </g>
  <g id="layer-destaque" data-layer-name="Detalhes Gráficos">
    <rect x="130" y="210" width="180" height="10" rx="5" fill="#F59E0B"/>
    <circle cx="205" cy="700" r="34" fill="#2563EB"/>
    <rect x="270" y="680" width="320" height="14" rx="7" fill="#CBD5E1"/>
    <rect x="270" y="712" width="210" height="10" rx="5" fill="#64748B"/>
  </g>
  <g id="layer-tipografia" data-layer-name="Textos">
    <text x="130" y="320" font-family="Plus Jakarta Sans, sans-serif" font-size="68" font-weight="700" fill="#F8FAFC">Automação</text>
    <text x="130" y="405" font-family="Plus Jakarta Sans, sans-serif" font-size="68" font-weight="700" fill="#60A5FA">Editorial 24/7</text>
    <text x="130" y="485" font-family="DM Sans, sans-serif" font-size="30" fill="#CBD5E1">Edite camadas, textos e cores em tempo real.</text>
  </g>
</svg>`;

function sanitizeSvg(raw: string): string {
  return DOMPurify.sanitize(raw, {
    USE_PROFILES: { svg: true, svgFilters: true },
    ADD_ATTR: ["data-layer-name"],
  });
}

function normalizeHex(val: string): string | null {
  const clean = val.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(clean)) return clean;
  if (/^#[0-9a-f]{3}$/.test(clean)) {
    return `#${clean[1]}${clean[1]}${clean[2]}${clean[2]}${clean[3]}${clean[3]}`;
  }
  return null;
}

function parseSvgDocument(svgText: string): Document | null {
  if (!svgText.trim()) return null;
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgText, "image/svg+xml");
  if (doc.querySelector("parsererror")) return null;
  return doc;
}

function serializeSvgDocument(doc: Document): string {
  const svgEl = doc.querySelector("svg");
  if (!svgEl) return "";
  return new XMLSerializer().serializeToString(svgEl);
}

export function ImageLayerStudio({
  initialPrompt = "",
  githubConfig,
  onNotify,
  onTaskQueued,
}: ImageLayerStudioProps) {
  const [prompt, setPrompt] = useState(
    initialPrompt || "Capa editorial moderna sobre produtividade com automação de vídeo"
  );
  const [aspectRatio, setAspectRatio] = useState<"1:1" | "9:16" | "16:9">("1:1");
  const [svgMarkup, setSvgMarkup] = useState<string>(() => sanitizeSvg(STARTER_SVG));
  const [originalSvg, setOriginalSvg] = useState<string>(() => sanitizeSvg(STARTER_SVG));
  const [activeEngine, setActiveEngine] = useState<string>("Composição inicial editável");
  const [generating, setGenerating] = useState(false);
  const [queueing, setQueueing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialPrompt) setPrompt(initialPrompt);
  }, [initialPrompt]);

  const sanitizedPreview = useMemo(() => sanitizeSvg(svgMarkup), [svgMarkup]);

  const { layers, texts, palette } = useMemo(() => {
    const doc = parseSvgDocument(sanitizedPreview);
    if (!doc) return { layers: [], texts: [], palette: [] };
    const svgEl = doc.querySelector("svg");
    if (!svgEl) return { layers: [], texts: [], palette: [] };

    const groupEls = Array.from(svgEl.children).filter(
      (el) => el.tagName.toLowerCase() === "g"
    );
    const parsedLayers: LayerItem[] = groupEls.map((g, idx) => ({
      index: idx,
      id: g.getAttribute("id") || `camada-${idx + 1}`,
      name: g.getAttribute("data-layer-name") || g.getAttribute("id") || `Camada ${idx + 1}`,
      visible: g.getAttribute("display") !== "none",
    }));

    const textEls = Array.from(svgEl.querySelectorAll("text"));
    const parsedTexts: TextItem[] = textEls.map((el, idx) => ({
      index: idx,
      text: el.textContent || "",
    }));

    const colorCounts = new Map<string, number>();
    svgEl.querySelectorAll("[fill], [stroke], stop[stop-color]").forEach((el) => {
      ["fill", "stroke", "stop-color"].forEach((attr) => {
        const raw = el.getAttribute(attr);
        if (!raw || raw.startsWith("url(") || raw === "none") return;
        const hex = normalizeHex(raw);
        if (hex) {
          colorCounts.set(hex, (colorCounts.get(hex) || 0) + 1);
        }
      });
    });

    const parsedPalette: ColorSwatch[] = Array.from(colorCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([color, count]) => ({ color, count }));

    return { layers: parsedLayers, texts: parsedTexts, palette: parsedPalette };
  }, [sanitizedPreview]);

  function mutateSvg(mutator: (svgEl: SVGSVGElement) => void) {
    const doc = parseSvgDocument(sanitizedPreview);
    const svgEl = doc?.querySelector("svg") as SVGSVGElement | null;
    if (!doc || !svgEl) return;
    mutator(svgEl);
    setSvgMarkup(sanitizeSvg(serializeSvgDocument(doc)));
  }

  function toggleLayerVisibility(layerIndex: number) {
    mutateSvg((svgEl) => {
      const groups = Array.from(svgEl.children).filter(
        (el) => el.tagName.toLowerCase() === "g"
      );
      const target = groups[layerIndex];
      if (!target) return;
      if (target.getAttribute("display") === "none") {
        target.removeAttribute("display");
      } else {
        target.setAttribute("display", "none");
      }
    });
  }

  function moveLayer(layerIndex: number, direction: -1 | 1) {
    mutateSvg((svgEl) => {
      const groups = Array.from(svgEl.children).filter(
        (el) => el.tagName.toLowerCase() === "g"
      );
      const swapIndex = layerIndex + direction;
      if (swapIndex < 0 || swapIndex >= groups.length) return;
      const a = groups[layerIndex];
      const b = groups[swapIndex];
      if (direction === -1) {
        svgEl.insertBefore(a, b);
      } else {
        svgEl.insertBefore(b, a);
      }
    });
  }

  function updateTextNode(textIndex: number, value: string) {
    mutateSvg((svgEl) => {
      const nodes = Array.from(svgEl.querySelectorAll("text"));
      if (nodes[textIndex]) {
        nodes[textIndex].textContent = value;
      }
    });
  }

  function replaceColor(oldColor: string, newColor: string) {
    const normalizedOld = normalizeHex(oldColor);
    const normalizedNew = normalizeHex(newColor);
    if (!normalizedOld || !normalizedNew) return;
    mutateSvg((svgEl) => {
      svgEl.querySelectorAll("[fill], [stroke], stop[stop-color]").forEach((el) => {
        ["fill", "stroke", "stop-color"].forEach((attr) => {
          const val = el.getAttribute(attr);
          if (val && normalizeHex(val) === normalizedOld) {
            el.setAttribute(attr, normalizedNew.toUpperCase());
          }
        });
      });
    });
  }

  async function handleGenerateSvg(e: React.FormEvent) {
    e.preventDefault();
    if (!prompt.trim() || generating) return;
    setGenerating(true);
    setError(null);
    try {
      const resp = await fetch("/api/svg/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: prompt.trim(), aspectRatio }),
      });
      const data = (await resp.json()) as { svg?: string; engine?: string; error?: string };
      if (!resp.ok || !data.svg) {
        throw new Error(data.error || "Não foi possível gerar o SVG em camadas.");
      }
      const clean = sanitizeSvg(data.svg);
      setSvgMarkup(clean);
      setOriginalSvg(clean);
      setActiveEngine(data.engine || "gemini-helium");
      onNotify("Arte em camadas gerada e pronta para edição.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao gerar SVG.");
    } finally {
      setGenerating(false);
    }
  }

  function handleUploadSvg(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || "");
      const clean = sanitizeSvg(text);
      if (!parseSvgDocument(clean)) {
        setError("O arquivo selecionado não é um SVG válido.");
        return;
      }
      setError(null);
      setSvgMarkup(clean);
      setOriginalSvg(clean);
      setActiveEngine(`Importado: ${file.name}`);
      onNotify("Arquivo SVG importado com segurança.");
    };
    reader.readAsText(file);
  }

  function handleExportPng() {
    const svgBlob = new Blob([sanitizedPreview], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const w = aspectRatio === "9:16" ? 720 : aspectRatio === "16:9" ? 1280 : 1000;
      const h = aspectRatio === "9:16" ? 1280 : aspectRatio === "16:9" ? 720 : 1000;
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob((blob) => {
          if (!blob) return;
          const pngUrl = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = pngUrl;
          a.download = `estudio-fluxo-${aspectRatio.replace(":", "x")}.png`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          URL.revokeObjectURL(pngUrl);
        }, "image/png");
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  }

  async function handleQueueImageTask() {
    const largura = aspectRatio === "9:16" ? 720 : aspectRatio === "16:9" ? 1280 : 1024;
    const altura = aspectRatio === "9:16" ? 1280 : aspectRatio === "16:9" ? 720 : 1024;
    const now = new Date().toISOString();
    const payload: TarefaAtualPayload = {
      id: `img-${Date.now()}`,
      status: "pendente",
      tipo: "imagem",
      proporcao: aspectRatio,
      largura,
      altura,
      tema: prompt.trim(),
      criado_em: now,
      atualizado_em: now,
    };

    if (!isGitHubConnected(githubConfig)) {
      saveLastLocalTask(payload);
      onTaskQueued(payload);
      downloadTextFile("tarefa_atual.json", JSON.stringify(payload, null, 2));
      onNotify("GitHub não conectado: tarefa_atual.json baixado localmente.");
      return;
    }

    setQueueing(true);
    try {
      await commitTarefaToGitHub(githubConfig, payload);
      onTaskQueued(payload);
      onNotify("Tarefa de imagem gravada em pedidos/tarefa_atual.json.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao enviar tarefa para o GitHub.");
    } finally {
      setQueueing(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 p-6 lg:p-8">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900">
            Gerador de Imagem e Camadas SVG
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Crie composições vetoriais editáveis, reordene grupos, altere textos e cores ao vivo ou envie um pedido PNG para o Hugging Face Space.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".svg,image/svg+xml"
            onChange={handleUploadSvg}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" />
            Importar SVG
          </button>
          <button
            type="button"
            onClick={() => setSvgMarkup(originalSvg)}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Restaurar
          </button>
        </div>
      </div>

      {/* Formulário de prompt */}
      <form
        onSubmit={handleGenerateSvg}
        className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 lg:flex-row lg:items-end"
      >
        <div className="flex-1">
          <label className="mb-1.5 block text-xs font-medium text-slate-700">
            Descrição visual da arte
          </label>
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ex: Capa para YouTube sobre inteligência artificial, formas geométricas limpas e título forte"
            className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
          />
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <span className="mb-1.5 block text-xs font-medium text-slate-700">Proporção</span>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(["1:1", "9:16", "16:9"] as const).map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => setAspectRatio(ratio)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium tabular-nums transition-colors whitespace-nowrap ${
                    aspectRatio === ratio
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {ratio}
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={generating || !prompt.trim()}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
          >
            {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {generating ? "Gerando..." : "Gerar camadas SVG"}
          </button>

          <button
            type="button"
            onClick={handleQueueImageTask}
            disabled={queueing || !prompt.trim()}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <Send className="h-4 w-4" />
            Enfileirar PNG
          </button>
        </div>
      </form>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Workspace dividido: Canvas + Inspetor */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="flex flex-col rounded-xl border border-slate-200 bg-white lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>Pré-visualização vetorial</span>
              <span aria-hidden="true">·</span>
              <span>{activeEngine}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  downloadTextFile("arte-camadas.svg", sanitizedPreview, "image/svg+xml")
                }
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Exportar .svg
              </button>
              <button
                type="button"
                onClick={handleExportPng}
                className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Exportar .png
              </button>
            </div>
          </div>

          <div className="flex flex-1 items-center justify-center bg-slate-100/70 p-6">
            <div
              className={`w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs [&_svg]:block [&_svg]:h-full [&_svg]:w-full ${
                aspectRatio === "9:16"
                  ? "max-w-[300px] aspect-[9/16]"
                  : aspectRatio === "16:9"
                    ? "aspect-[16/9]"
                    : "max-w-[460px] aspect-square"
              }`}
              // SVG sanitizado estritamente com DOMPurify ({ USE_PROFILES: { svg: true } })
              dangerouslySetInnerHTML={{ __html: sanitizedPreview }}
            />
          </div>
        </div>

        {/* Inspetor de Camadas, Textos e Cores */}
        <div className="flex flex-col divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white lg:col-span-5">
          {/* Camadas <g> */}
          <div className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Camadas (&lt;g&gt;)</h3>
              <span className="text-xs text-slate-500 tabular-nums">{layers.length} itens</span>
            </div>
            {layers.length === 0 ? (
              <p className="text-xs text-slate-500">Nenhuma camada &lt;g&gt; encontrada neste SVG.</p>
            ) : (
              <div className="space-y-2">
                {layers.map((layer, idx) => (
                  <div
                    key={`${layer.id}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-slate-800">{layer.name}</div>
                      <div className="truncate font-mono text-[11px] text-slate-500">#{layer.id}</div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveLayer(idx, -1)}
                        disabled={idx === 0}
                        aria-label="Mover camada para baixo na ordem"
                        className="rounded p-1.5 text-slate-500 hover:bg-white hover:text-slate-900 disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveLayer(idx, 1)}
                        disabled={idx === layers.length - 1}
                        aria-label="Mover camada para cima na ordem"
                        className="rounded p-1.5 text-slate-500 hover:bg-white hover:text-slate-900 disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleLayerVisibility(idx)}
                        aria-label={layer.visible ? "Ocultar camada" : "Mostrar camada"}
                        className="rounded p-1.5 text-slate-600 hover:bg-white hover:text-blue-700"
                      >
                        {layer.visible ? (
                          <Eye className="h-4 w-4" />
                        ) : (
                          <EyeOff className="h-4 w-4 text-slate-400" />
                        )}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Textos editáveis */}
          <div className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Textos ao vivo (&lt;text&gt;)</h3>
              <span className="text-xs text-slate-500 tabular-nums">{texts.length} campos</span>
            </div>
            {texts.length === 0 ? (
              <p className="text-xs text-slate-500">Nenhum elemento de texto neste SVG.</p>
            ) : (
              <div className="space-y-2.5">
                {texts.map((item) => (
                  <input
                    key={item.index}
                    type="text"
                    value={item.text}
                    onChange={(e) => updateTextNode(item.index, e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
                  />
                ))}
              </div>
            )}
          </div>

          {/* Paleta de cores */}
          <div className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Cores da composição</h3>
              <span className="text-xs text-slate-500 tabular-nums">{palette.length} tons</span>
            </div>
            {palette.length === 0 ? (
              <p className="text-xs text-slate-500">Nenhuma cor hexadecimal editável detectada.</p>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                {palette.map((swatch) => (
                  <label
                    key={swatch.color}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 px-2.5 py-2 hover:bg-slate-50"
                  >
                    <input
                      type="color"
                      value={swatch.color}
                      onChange={(e) => replaceColor(swatch.color, e.target.value)}
                      className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                    />
                    <span className="font-mono text-xs uppercase text-slate-700">
                      {swatch.color}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
