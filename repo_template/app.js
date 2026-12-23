(() => {
  const STORAGE_KEY = "estudio_fluxo_github_cfg_v1";
  const TAREFA_PATH = "pedidos/tarefa_atual.json";

  const TITLES = {
    chat: "Chat de IA",
    imagem: "Gerador de Imagem",
    video: "Gerador de Vídeo",
    status: "Status & Publicação Automática",
  };

  let videoFormatSelected = null;

  const $ = (id) => document.getElementById(id);

  function showToast(message) {
    const el = $("toast");
    el.textContent = message;
    el.classList.remove("hidden");
    setTimeout(() => el.classList.add("hidden"), 3800);
  }

  function loadConfig() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    } catch {
      return {};
    }
  }

  function saveConfig(cfg) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    updateIndicator();
  }

  function updateIndicator() {
    const cfg = loadConfig();
    const ok = cfg.owner && cfg.repo && cfg.token;
    $("repo-indicator").textContent = ok
      ? `${cfg.owner}/${cfg.repo} · ${cfg.branch || "main"}`
      : "Repositório não conectado";
    $("gh-status").textContent = ok
      ? "Token salvo somente neste navegador."
      : "Informe dono, repositório e token GitHub.";
  }

  function initConfigForm() {
    const cfg = loadConfig();
    $("gh-owner").value = cfg.owner || "";
    $("gh-repo").value = cfg.repo || "";
    $("gh-branch").value = cfg.branch || "main";
    $("gh-token").value = cfg.token || "";
    updateIndicator();

    $("save-gh").addEventListener("click", () => {
      saveConfig({
        owner: $("gh-owner").value.trim(),
        repo: $("gh-repo").value.trim(),
        branch: $("gh-branch").value.trim() || "main",
        token: $("gh-token").value.trim(),
      });
      showToast("Configuração salva localmente no navegador.");
    });
  }

  function switchMode(mode) {
    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === mode);
    });
    document.querySelectorAll(".panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === `panel-${mode}`);
    });
    $("mode-title").textContent = TITLES[mode] || "Estúdio Fluxo";

    if (mode === "video") {
      // Sempre pergunta o formato ao selecionar o modo de vídeo
      videoFormatSelected = null;
      $("video-choice").classList.remove("hidden");
      $("video-form").classList.add("hidden");
    }
    if (mode === "status") {
      refreshStatus();
    }
  }

  async function githubRequest(path, options = {}) {
    const cfg = loadConfig();
    if (!cfg.owner || !cfg.repo || !cfg.token) {
      throw new Error("Conecte seu repositório GitHub na barra lateral primeiro.");
    }
    const resp = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
    });
    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`GitHub API ${resp.status}: ${errText.slice(0, 180)}`);
    }
    return resp.json();
  }

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let binary = "";
    bytes.forEach((b) => (binary += String.fromCharCode(b)));
    return btoa(binary);
  }

  function base64ToUtf8(b64) {
    const binary = atob(b64.replace(/\n/g, ""));
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }

  async function commitTarefa(payload) {
    const cfg = loadConfig();
    const branch = cfg.branch || "main";
    let sha;

    try {
      const existing = await githubRequest(`/contents/${TAREFA_PATH}?ref=${encodeURIComponent(branch)}`);
      sha = existing.sha;
    } catch {
      sha = undefined;
    }

    const body = {
      message: `chore(fila): nova tarefa ${payload.tipo} (${payload.id})`,
      content: utf8ToBase64(JSON.stringify(payload, null, 2) + "\n"),
      branch,
      ...(sha ? { sha } : {}),
    };

    await githubRequest(`/contents/${TAREFA_PATH}`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
  }

  async function refreshStatus() {
    try {
      const cfg = loadConfig();
      const branch = cfg.branch || "main";
      const file = await githubRequest(`/contents/${TAREFA_PATH}?ref=${encodeURIComponent(branch)}`);
      const decoded = base64ToUtf8(file.content);
      $("status-json").textContent = decoded;

      const runs = await githubRequest("/actions/runs?per_page=6");
      const list = $("runs-list");
      if (!runs.workflow_runs || runs.workflow_runs.length === 0) {
        list.textContent = "Nenhuma execução registrada ainda.";
        return;
      }
      list.innerHTML = "";
      runs.workflow_runs.forEach((run) => {
        const div = document.createElement("div");
        div.className = "run-item";
        const left = document.createElement("span");
        left.textContent = `${run.display_title} · ${run.event}`;
        const right = document.createElement("a");
        right.href = run.html_url;
        right.target = "_blank";
        right.rel = "noreferrer";
        right.textContent = `${run.conclusion || run.status}`;
        div.append(left, right);
        list.appendChild(div);
      });
    } catch (err) {
      $("status-json").textContent = err.message;
    }
  }

  function addChatMessage(role, text) {
    const div = document.createElement("div");
    div.className = `msg ${role}`;
    div.textContent = text;
    $("chat-log").appendChild(div);
    $("chat-log").scrollTop = $("chat-log").scrollHeight;
  }

  function initChat() {
    addChatMessage(
      "bot",
      "Olá! No GitHub Pages estático não expomos chaves de API. Escreva sua ideia abaixo para gerar um briefing pronto e enviar direto para o robô do GitHub Actions."
    );
    $("chat-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const input = $("chat-input");
      const text = input.value.trim();
      if (!text) return;
      input.value = "";
      addChatMessage("user", text);
      addChatMessage(
        "bot",
        `Ideia registrada: "${text}".\n\nPara produzir com roteiro Gemini e narração automática, abra o modo "Gerador de Vídeo", escolha 9:16 (Curto) ou 16:9 (Longo) e envie para pedidos/tarefa_atual.json.`
      );
    });
  }

  function initImageForm() {
    $("image-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const [largura, altura] = $("img-size").value.split("x").map(Number);
      const now = new Date().toISOString();
      const payload = {
        id: `img-${Date.now()}`,
        status: "pendente",
        tipo: "imagem",
        tema: $("img-prompt").value.trim(),
        largura,
        altura,
        criado_em: now,
        atualizado_em: now,
      };
      try {
        await commitTarefa(payload);
        showToast("Tarefa de imagem gravada! O GitHub Actions foi acionado.");
        switchMode("status");
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  function initVideoForm() {
    document.querySelectorAll(".format-card").forEach((card) => {
      card.addEventListener("click", () => {
        videoFormatSelected = card.dataset.format;
        $("video-choice").classList.add("hidden");
        $("video-form").classList.remove("hidden");
        $("video-form-title").textContent =
          videoFormatSelected === "curto"
            ? "Novo Vídeo Curto (9:16 · Reels/Shorts até 60s)"
            : "Novo Vídeo Longo (16:9 · Roteirizado para YouTube)";
      });
    });

    $("change-video-format").addEventListener("click", () => {
      videoFormatSelected = null;
      $("video-choice").classList.remove("hidden");
      $("video-form").classList.add("hidden");
    });

    $("video-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!videoFormatSelected) {
        showToast("Escolha entre Vídeo Curto (9:16) ou Vídeo Longo (16:9).");
        return;
      }
      const now = new Date().toISOString();
      const payload = {
        id: `vid-${Date.now()}`,
        status: "pendente",
        tipo: "video",
        formato: videoFormatSelected,
        proporcao: videoFormatSelected === "curto" ? "9:16" : "16:9",
        duracao_alvo_segundos: videoFormatSelected === "curto" ? 45 : 240,
        tema: $("vid-tema").value.trim(),
        instrucoes: $("vid-instrucoes").value.trim(),
        voz_tts: $("vid-voz").value,
        estilo_visual: $("vid-estilo").value.trim(),
        publicar_youtube: $("pub-yt").checked,
        publicar_instagram: $("pub-ig").checked,
        roteiro: [],
        criado_em: now,
        atualizado_em: now,
      };
      try {
        await commitTarefa(payload);
        showToast("Tarefa de vídeo gravada! O robô 24/7 já foi disparado.");
        switchMode("status");
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchMode(btn.dataset.mode));
  });
  $("refresh-status").addEventListener("click", refreshStatus);

  initConfigForm();
  initChat();
  initImageForm();
  initVideoForm();
})();
