import { useState, useRef, useEffect } from "react";
import { Send, ArrowUpRight, Trash2, Loader2 } from "lucide-react";
import type { ChatMessage } from "../types";

interface ChatPanelProps {
  onSendIdeaToVideo: (idea: string) => void;
  onSendIdeaToImage: (idea: string) => void;
}

const STARTER_PROMPTS = [
  "Sugira 5 ideias de Reels/Shorts sobre produtividade com IA",
  "Crie um gancho de 3 segundos para vídeo longo no YouTube",
  "Como estruturar um calendário semanal de postagens automáticas?",
];

export function ChatPanel({ onSendIdeaToVideo, onSendIdeaToImage }: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "Olá! Sou o estrategista editorial do Estúdio Fluxo. Posso ajudar a planejar pautas de vídeos curtos (9:16), roteiros longos (16:9), títulos magnéticos ou conceitos visuais em camadas.",
      timestamp: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text: trimmed,
      timestamp: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput("");
    setError(null);
    setLoading(true);

    try {
      const resp = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
        }),
      });
      const data = (await resp.json()) as { reply?: string; error?: string };
      if (!resp.ok || !data.reply) {
        throw new Error(data.error || "Não foi possível obter resposta agora.");
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: data.reply as string,
          timestamp: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao enviar mensagem.");
    } finally {
      setLoading(false);
    }
  }

  function clearConversation() {
    setError(null);
    setMessages([
      {
        id: `welcome-${Date.now()}`,
        role: "assistant",
        text: "Conversa reiniciada. Qual tema ou campanha vamos planejar agora?",
        timestamp: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
      },
    ]);
  }

  return (
    <div className="mx-auto flex h-full w-full max-w-5xl flex-col gap-5 p-6 lg:p-8">
      {/* Banner editorial limpo */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900">
            Planejamento e ideias com IA
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Converse para refinar ganchos, ângulos e pautas antes de enviar à fila automática.
          </p>
        </div>
        <button
          type="button"
          onClick={clearConversation}
          className="inline-flex shrink-0 items-center gap-2 self-start rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap sm:self-auto"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Limpar conversa
        </button>
      </div>

      {/* Sugestões rápidas */}
      <div className="flex flex-wrap gap-2">
        {STARTER_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            onClick={() => sendMessage(prompt)}
            disabled={loading}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:border-blue-300 hover:text-blue-700 disabled:opacity-50"
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Área de conversa */}
      <div className="flex min-h-[380px] flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
            >
              <div className="mb-1 flex items-center gap-2 text-xs text-slate-500">
                <span>{msg.role === "user" ? "Você" : "Estrategista"}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{msg.timestamp}</span>
              </div>
              <div
                className={`max-w-[82%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                  msg.role === "user"
                    ? "bg-blue-700 text-white"
                    : "bg-slate-100 text-slate-900"
                }`}
              >
                {msg.text}
              </div>
              {msg.role === "assistant" && msg.id !== "welcome" && !msg.id.startsWith("welcome-") && (
                <div className="mt-2 flex flex-wrap gap-3 text-xs font-medium">
                  <button
                    type="button"
                    onClick={() => onSendIdeaToVideo(msg.text.slice(0, 260))}
                    className="inline-flex items-center gap-1 text-blue-700 hover:underline whitespace-nowrap"
                  >
                    Transformar em vídeo
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onSendIdeaToImage(msg.text.slice(0, 220))}
                    className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 hover:underline whitespace-nowrap"
                  >
                    Criar arte em camadas
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          ))}

          {loading && (
            <div className="flex items-center gap-2 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-blue-700" />
              <span>Elaborando resposta...</span>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {error}
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="flex items-center gap-3 border-t border-slate-200 bg-slate-50 p-4"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Descreva seu nicho, objetivo ou peça roteiros e títulos..."
            className="flex-1 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
          >
            <Send className="h-4 w-4" />
            Enviar
          </button>
        </form>
      </div>
    </div>
  );
}
