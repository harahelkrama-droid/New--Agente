# Estúdio Fluxo — Automação de Conteúdo 24/7 (100% Gratuito)

Arquitetura pronta para produção hospedada em **GitHub + GitHub Pages + GitHub Actions + Hugging Face Spaces**, sem expor nenhuma chave de API no frontend.

## Árvore do Repositório

```text
.
├── index.html                        # Interface web responsiva (GitHub Pages)
├── style.css                         # Estilos do painel
├── app.js                            # 4 modos + gravação em pedidos/tarefa_atual.json via GitHub PAT
├── pedidos/
│   └── tarefa_atual.json             # Fila que dispara o GitHub Actions automaticamente
├── hf_space/
│   ├── app.py                        # FastAPI sob demanda (edge-tts + legendas + zoom suave + ffmpeg)
│   ├── Dockerfile                    # Container Hugging Face Spaces (porta 7860)
│   └── requirements.txt              # Dependências Python do Space
├── .github/
│   └── workflows/
│       └── automacao.yml             # Push em tarefa_atual.json + cron a cada 30 min (24/7)
├── bot_principal.py                  # Gemini + HF Space + YouTube Shorts/Longo + Instagram + Comentários
├── requirements-bot.txt              # Dependências Python do Actions
└── README.md                         # Este guia passo a passo
```

---

## Passo 1 — Criar o repositório no GitHub e ativar o GitHub Pages

1. Crie um repositório no GitHub (público é recomendado para cota gratuita ilimitada de minutos do GitHub Actions).
2. Envie todos os arquivos acima preservando exatamente a estrutura de pastas.
3. Acesse **Settings → Pages**.
4. Em **Build and deployment**, selecione:
   - **Source**: `Deploy from a branch`
   - **Branch**: `main` e pasta `/ (root)`
5. Clique em **Save**. Em cerca de 1 minuto o site estará publicado em `https://SEU-USUARIO.github.io/SEU-REPOSITORIO/`.
6. Acesse **Settings → Actions → General → Workflow permissions** e marque **Read and write permissions** (necessário para o bot atualizar `pedidos/tarefa_atual.json` e `pedidos/comentarios_respondidos.json`).

---

## Passo 2 — Criar o Space gratuito no Hugging Face (Gerador Visual Sob Demanda)

1. Crie uma conta gratuita em [huggingface.co](https://huggingface.co).
2. Clique em **New Space**:
   - **SDK**: `Docker`
   - **Template**: `Blank`
   - **Hardware**: `CPU basic (free)` (entra em suspensão automática quando ocioso e acorda ao receber requisição HTTP).
3. Envie os 3 arquivos da pasta `hf_space/` (`app.py`, `Dockerfile`, `requirements.txt`) para a raiz do Space.
4. Opcional (recomendado): em **Settings → Variables and secrets** do Space, crie o secret `SPACE_API_TOKEN` com uma senha aleatória longa para proteger os endpoints `/gerar-imagem` e `/gerar-video`.
5. Quando o build terminar, copie a URL direta do Space (formato `https://SEU-USUARIO-NOME-DO-SPACE.hf.space`).

---

## Passo 3 — Configurar os Secrets no GitHub Actions

No seu repositório GitHub, acesse **Settings → Secrets and variables → Actions → New repository secret** e cadastre exatamente estes nomes:

| Nome do Secret | Onde obter gratuitamente |
| --- | --- |
| `GEMINI_API_KEY` | Acesse o Google AI Studio → **Get API key** e crie uma chave gratuita. O bot usa o modelo configurável via `GEMINI_MODEL` (padrão `gemini-helium`). |
| `YT_TOKEN_JSON` | No Google Cloud Console, ative a **YouTube Data API v3**, crie credenciais OAuth (tipo *Desktop app*), execute o fluxo OAuth com os escopos `youtube.upload` e `youtube.force-ssl` e cole o JSON completo contendo `token`, `refresh_token`, `token_uri`, `client_id` e `client_secret`. |
| `IG_ACCESS_TOKEN` | No Meta for Developers, conecte uma conta profissional (Creator ou Business) do Instagram a uma Página do Facebook e gere um *Long-Lived User Access Token* com `instagram_basic`, `instagram_content_publish`, `instagram_manage_comments` e `pages_show_list`. |
| `IG_ACCOUNT_ID` | ID numérico da sua conta comercial do Instagram retornado por `GET /me/accounts?fields=instagram_business_account` na Graph API. |
| `HF_SPACE_URL` | URL pública do seu Space Hugging Face (sem barra no final), ex.: `https://usuario-estudio-fluxo.hf.space`. |
| `SPACE_API_TOKEN` | *(Opcional)* Mesmo valor definido no Space do Hugging Face para autenticar as chamadas Bearer. |

> **Observação de segurança:** `GITHUB_TOKEN` é fornecido automaticamente pelo próprio GitHub Actions e não precisa ser cadastrado manualmente.

---

## Passo 4 — Conectar o navegador ao repositório (GitHub Pages)

1. Gere um **Fine-grained Personal Access Token** em **GitHub → Settings → Developer settings → Personal access tokens**:
   - Restrinja apenas ao repositório do Estúdio Fluxo.
   - Conceda permissão **Contents: Read and write** e **Actions: Read-only**.
2. Abra a página publicada no GitHub Pages.
3. Na barra lateral **Conexão GitHub**, preencha dono, repositório, branch (`main`) e cole o token. Ele fica salvo **exclusivamente no `localStorage` do seu navegador**.

---

## Passo 5 — Como o fluxo funciona 24/7

1. Ao escolher **Gerador de Vídeo**, o sistema sempre pergunta antes se você deseja:
   - **Vídeo Curto [9:16 até 60s para Reels/Shorts]**
   - **Vídeo Longo [16:9 roteirizado para YouTube]**
2. Ao confirmar, o site grava `pedidos/tarefa_atual.json` com `"status": "pendente"`.
3. O push dispara `.github/workflows/automacao.yml`:
   - Gemini cria título magnético, gancho, legenda persuasiva, hashtags e roteiro por cenas.
   - O bot acorda o Hugging Face Space, gera as imagens e monta o `.mp4` com `edge-tts` (PT-BR), legendas `.srt` queimadas e zoom suave (`ffmpeg`).
   - O vídeo é publicado no YouTube Studio (com `#Shorts` quando 9:16) e no Instagram via Graph API.
4. A cada **30 minutos** (`cron: "*/30 * * * *"`), o mesmo workflow verifica novos comentários no YouTube e no Instagram e responde automaticamente com tom amigável via Gemini, salvando os IDs já respondidos em `pedidos/comentarios_respondidos.json`.
