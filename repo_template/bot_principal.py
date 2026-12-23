"""
Robô 24/7 — Estúdio Fluxo (GitHub Actions)
1. Monitora e processa pedidos/tarefa_atual.json (gatilho por push).
2. Gera roteiro, título magnético, gancho, legenda persuasiva e hashtags via Gemini.
3. Acorda o Hugging Face Space sob demanda e baixa o .mp4 ou .png pronto.
4. Publica automaticamente no YouTube Studio (Shorts se 9:16) e Instagram (Graph API).
5. Monitora e responde comentários novos nas duas plataformas a cada 30 minutos.
"""

from __future__ import annotations

import json
import os
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
from google import genai
from google.genai import types
from google.oauth2.credentials import Credentials
from googleapiclient.discovery import build
from googleapiclient.http import MediaFileUpload

TAREFA_PATH = Path("pedidos/tarefa_atual.json")
HISTORICO_COMENTARIOS_PATH = Path("pedidos/comentarios_respondidos.json")
SAIDA_DIR = Path("saida")

GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-helium").strip() or "gemini-helium"
HF_SPACE_URL = os.environ.get("HF_SPACE_URL", "").strip().rstrip("/")
SPACE_API_TOKEN = os.environ.get("SPACE_API_TOKEN", "").strip()

YT_TOKEN_JSON = os.environ.get("YT_TOKEN_JSON", "").strip()
IG_ACCESS_TOKEN = os.environ.get("IG_ACCESS_TOKEN", "").strip()
IG_ACCOUNT_ID = os.environ.get("IG_ACCOUNT_ID", "").strip()

GITHUB_TOKEN = os.environ.get("GITHUB_TOKEN", "").strip()
GITHUB_REPOSITORY = os.environ.get("GITHUB_REPOSITORY", "").strip()
MODO_EXECUCAO = os.environ.get("MODO_EXECUCAO", "auto").strip().lower()

GRAPH_API_VERSION = "v21.0"
GRAPH_BASE = f"https://graph.facebook.com/{GRAPH_API_VERSION}"


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def log(msg: str) -> None:
    print(f"[{utc_now_iso()}] {msg}", flush=True)


def carregar_json(path: Path, padrao: Any) -> Any:
    if not path.exists():
        return padrao
    return json.loads(path.read_text(encoding="utf-8"))


def salvar_json(path: Path, dados: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(dados, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def cliente_gemini() -> genai.Client:
    if not GEMINI_API_KEY:
        raise RuntimeError("Secret GEMINI_API_KEY não configurado no GitHub Actions.")
    return genai.Client(api_key=GEMINI_API_KEY)


def extrair_json_texto(bruto: str) -> dict[str, Any]:
    texto = bruto.strip()
    bloco = re.search(r"```(?:json)?\s*([\s\S]*?)```", texto)
    if bloco:
        texto = bloco.group(1).strip()
    return json.loads(texto)


def gerar_pacote_editorial_e_roteiro(tarefa: dict[str, Any]) -> dict[str, Any]:
    """Usa Gemini para gerar roteiro em cenas + título, gancho, legenda e hashtags."""
    client = cliente_gemini()
    formato = tarefa.get("formato", "curto")
    tema = tarefa.get("tema", "")
    instrucoes = tarefa.get("instrucoes", "")
    cenas_existentes = tarefa.get("roteiro") or []

    especificacao_formato = (
        "Vídeo Curto vertical (9:16, Reels/Shorts, 35 a 55 segundos, 4 a 6 cenas rápidas)."
        if formato == "curto"
        else "Vídeo Longo horizontal (16:9, YouTube, 3 a 5 minutos, 8 a 12 cenas bem desenvolvidas)."
    )

    prompt = f"""
Você é um estrategista sênior de conteúdo digital e roteirista viral em português do Brasil.
Analise o pedido abaixo e devolva APENAS um JSON válido com:
1. "titulo": título magnético com alto CTR (máx. 90 caracteres).
2. "gancho": frase de abertura irresistível para os primeiros 3 segundos.
3. "legenda": legenda persuasiva focada em reter seguidores antigos, atrair público novo e incentivar comentários reais (inclua uma pergunta final).
4. "hashtags": lista de 8 a 12 hashtags estratégicas sem espaço (ex: "#tecnologia").
5. "cenas": lista de objetos {{"narracao": "...", "prompt_visual": "descrição visual em inglês para geração de imagem fotorrealista, sem texto na imagem", "duracao_minima": 4.0}}.

Formato: {especificacao_formato}
Tema: {tema}
Instruções adicionais: {instrucoes}
Roteiro sugerido pelo usuário (se vazio, crie do zero): {json.dumps(cenas_existentes, ensure_ascii=False)}

Responda somente com JSON válido.
""".strip()

    resposta = client.models.generate_content(
        model=GEMINI_MODEL,
        contents=prompt,
        config=types.GenerateContentConfig(response_mime_type="application/json"),
    )
    return extrair_json_texto(resposta.text or "{}")


def acordar_hf_space() -> None:
    if not HF_SPACE_URL:
        raise RuntimeError("Secret HF_SPACE_URL não configurado.")
    log(f"Acordando Hugging Face Space em {HF_SPACE_URL}/health ...")
    with httpx.Client(timeout=30.0, follow_redirects=True) as client:
        for tentativa in range(1, 16):
            try:
                r = client.get(f"{HF_SPACE_URL}/health")
                if r.status_code == 200:
                    log("Hugging Face Space ativo e pronto.")
                    return
            except Exception as exc:
                log(f"Tentativa {tentativa}/15 aguardando despertar do Space: {exc}")
            time.sleep(10)
    raise RuntimeError("Hugging Face Space não respondeu dentro do tempo limite.")


def chamar_geracao_hf(endpoint: str, payload: dict[str, Any], destino: Path) -> Path:
    headers = {"Content-Type": "application/json"}
    if SPACE_API_TOKEN:
        headers["Authorization"] = f"Bearer {SPACE_API_TOKEN}"

    SAIDA_DIR.mkdir(parents=True, exist_ok=True)
    log(f"Enviando renderização para {HF_SPACE_URL}{endpoint} ...")
    with httpx.Client(timeout=httpx.Timeout(900.0, connect=30.0), follow_redirects=True) as client:
        with client.stream("POST", f"{HF_SPACE_URL}{endpoint}", json=payload, headers=headers) as resp:
            if resp.status_code >= 400:
                detalhe = resp.read().decode("utf-8", errors="ignore")
                raise RuntimeError(f"Erro HF Space ({resp.status_code}): {detalhe[:500]}")
            with open(destino, "wb") as f:
                for chunk in resp.iter_bytes():
                    f.write(chunk)
    log(f"Arquivo salvo em {destino} ({destino.stat().st_size // 1024} KB).")
    return destino


def criar_release_temporaria_github(arquivo: Path, tag: str) -> tuple[str, int]:
    """Hospeda o MP4 temporariamente em uma Release pública do GitHub para a Instagram Graph API."""
    if not GITHUB_TOKEN or not GITHUB_REPOSITORY:
        raise RuntimeError("GITHUB_TOKEN ou GITHUB_REPOSITORY ausente para publicar no Instagram.")

    headers = {
        "Authorization": f"Bearer {GITHUB_TOKEN}",
        "Accept": "application/vnd.github+json",
    }
    with httpx.Client(timeout=120.0) as client:
        r_rel = client.post(
            f"https://api.github.com/repos/{GITHUB_REPOSITORY}/releases",
            headers=headers,
            json={
                "tag_name": tag,
                "name": f"Mídia temporária {tag}",
                "body": "Arquivo temporário gerado automaticamente para ingestão pelo Instagram Graph API.",
                "draft": False,
                "prerelease": True,
            },
        )
        r_rel.raise_for_status()
        rel = r_rel.json()
        upload_url = rel["upload_url"].split("{")[0]
        release_id = int(rel["id"])

        with open(arquivo, "rb") as f:
            r_up = client.post(
                f"{upload_url}?name={arquivo.name}",
                headers={**headers, "Content-Type": "video/mp4"},
                content=f.read(),
            )
            r_up.raise_for_status()
            asset = r_up.json()
            return asset["browser_download_url"], release_id


def remover_release_temporaria_github(release_id: int) -> None:
    if not GITHUB_TOKEN or not GITHUB_REPOSITORY:
        return
    headers = {
        "Authorization": f"Bearer {GITHUB_TOKEN}",
        "Accept": "application/vnd.github+json",
    }
    try:
        with httpx.Client(timeout=30.0) as client:
            client.delete(
                f"https://api.github.com/repos/{GITHUB_REPOSITORY}/releases/{release_id}",
                headers=headers,
            )
    except Exception:
        pass


def servico_youtube():
    if not YT_TOKEN_JSON:
        return None
    dados = json.loads(YT_TOKEN_JSON)
    creds = Credentials.from_authorized_user_info(
        dados,
        scopes=[
            "https://www.googleapis.com/auth/youtube.upload",
            "https://www.googleapis.com/auth/youtube.force-ssl",
        ],
    )
    return build("youtube", "v3", credentials=creds, cache_discovery=False)


def publicar_youtube(
    arquivo_mp4: Path,
    seo: dict[str, Any],
    formato: str,
) -> str | None:
    youtube = servico_youtube()
    if youtube is None:
        log("YT_TOKEN_JSON não configurado — pulando upload no YouTube.")
        return None

    titulo = (seo.get("titulo") or "Vídeo Estúdio Fluxo").strip()
    hashtags = [h if h.startswith("#") else f"#{h}" for h in (seo.get("hashtags") or [])]
    if formato == "curto" and "#Shorts" not in titulo and "#shorts" not in titulo.lower():
        titulo = f"{titulo[:88]} #Shorts"

    descricao = f"{seo.get('gancho', '')}\n\n{seo.get('legenda', '')}\n\n{' '.join(hashtags)}".strip()
    tags = [h.lstrip("#") for h in hashtags][:15]

    corpo = {
        "snippet": {
            "title": titulo[:100],
            "description": descricao[:4900],
            "tags": tags,
            "categoryId": "22",
            "defaultLanguage": "pt-BR",
        },
        "status": {
            "privacyStatus": "public",
            "selfDeclaredMadeForKids": False,
        },
    }

    media = MediaFileUpload(str(arquivo_mp4), mimetype="video/mp4", resumable=True)
    req = youtube.videos().insert(part="snippet,status", body=corpo, media_body=media)
    resposta = None
    while resposta is None:
        _, resposta = req.next_chunk()

    video_id = resposta.get("id", "")
    log(f"Vídeo publicado no YouTube: https://youtu.be/{video_id}")
    return video_id


def publicar_instagram(
    arquivo_mp4: Path,
    seo: dict[str, Any],
    formato: str,
) -> str | None:
    if not IG_ACCESS_TOKEN or not IG_ACCOUNT_ID:
        log("IG_ACCESS_TOKEN ou IG_ACCOUNT_ID não configurado — pulando upload no Instagram.")
        return None

    tag = f"media-{int(time.time())}"
    video_url, release_id = criar_release_temporaria_github(arquivo_mp4, tag)
    hashtags = [h if h.startswith("#") else f"#{h}" for h in (seo.get("hashtags") or [])]
    legenda = f"{seo.get('gancho', '')}\n\n{seo.get('legenda', '')}\n\n{' '.join(hashtags)}".strip()[:2200]
    media_type = "REELS" if formato == "curto" else "VIDEO"

    try:
        with httpx.Client(timeout=120.0) as client:
            r_cria = client.post(
                f"{GRAPH_BASE}/{IG_ACCOUNT_ID}/media",
                data={
                    "media_type": media_type,
                    "video_url": video_url,
                    "caption": legenda,
                    "share_to_feed": "true",
                    "access_token": IG_ACCESS_TOKEN,
                },
            )
            r_cria.raise_for_status()
            container_id = r_cria.json()["id"]

            for _ in range(30):
                r_status = client.get(
                    f"{GRAPH_BASE}/{container_id}",
                    params={"fields": "status_code", "access_token": IG_ACCESS_TOKEN},
                )
                r_status.raise_for_status()
                status_code = r_status.json().get("status_code")
                if status_code == "FINISHED":
                    break
                if status_code == "ERROR":
                    raise RuntimeError(f"Instagram falhou ao processar container {container_id}.")
                time.sleep(8)

            r_pub = client.post(
                f"{GRAPH_BASE}/{IG_ACCOUNT_ID}/media_publish",
                data={"creation_id": container_id, "access_token": IG_ACCESS_TOKEN},
            )
            r_pub.raise_for_status()
            media_id = r_pub.json()["id"]
            log(f"Publicação concluída no Instagram (ID: {media_id}).")
            return media_id
    finally:
        remover_release_temporaria_github(release_id)


def gerar_resposta_comentario(comentario: str, plataforma: str, autor: str) -> str:
    client = cliente_gemini()
    prompt = f"""
Você gerencia a comunidade de um canal criativo no {plataforma}.
Responda ao comentário abaixo em português do Brasil com tom amigável, autêntico,
engajador e que incentive o usuário a continuar conversando (máximo 2 frases curtas, sem hashtags).
Autor: {autor}
Comentário: "{comentario}"
""".strip()
    resp = client.models.generate_content(model=GEMINI_MODEL, contents=prompt)
    return (resp.text or "Obrigado por comentar! O que você gostaria de ver no próximo vídeo?").strip()


def responder_comentarios_youtube(historico: dict[str, list[str]]) -> int:
    youtube = servico_youtube()
    if youtube is None:
        return 0

    respondidos = set(historico.get("youtube", []))
    total_novos = 0

    canais = youtube.channels().list(part="contentDetails", mine=True).execute()
    items = canais.get("items", [])
    if not items:
        return 0
    uploads_playlist = items[0]["contentDetails"]["relatedPlaylists"]["uploads"]
    videos = youtube.playlistItems().list(
        part="contentDetails", playlistId=uploads_playlist, maxResults=10
    ).execute()

    for item in videos.get("items", []):
        vid = item["contentDetails"]["videoId"]
        try:
            threads = youtube.commentThreads().list(
                part="snippet", videoId=vid, maxResults=20, order="time"
            ).execute()
        except Exception:
            continue

        for th in threads.get("items", []):
            cid = th["id"]
            if cid in respondidos:
                continue
            if th["snippet"].get("totalReplyCount", 0) > 0:
                respondidos.add(cid)
                continue
            top = th["snippet"]["topLevelComment"]["snippet"]
            texto = top.get("textOriginal", "")
            autor = top.get("authorDisplayName", "seguidor")
            if not texto.strip():
                continue

            resposta = gerar_resposta_comentario(texto, "YouTube", autor)
            youtube.comments().insert(
                part="snippet",
                body={"snippet": {"parentId": cid, "textOriginal": resposta}},
            ).execute()
            respondidos.add(cid)
            total_novos += 1
            log(f"Respondido comentário YouTube de {autor}.")

    historico["youtube"] = sorted(respondidos)[-500:]
    return total_novos


def responder_comentarios_instagram(historico: dict[str, list[str]]) -> int:
    if not IG_ACCESS_TOKEN or not IG_ACCOUNT_ID:
        return 0

    respondidos = set(historico.get("instagram", []))
    total_novos = 0

    with httpx.Client(timeout=45.0) as client:
        r_midias = client.get(
            f"{GRAPH_BASE}/{IG_ACCOUNT_ID}/media",
            params={"fields": "id,caption", "limit": 10, "access_token": IG_ACCESS_TOKEN},
        )
        if r_midias.status_code != 200:
            return 0

        for midia in r_midias.json().get("data", []):
            r_com = client.get(
                f"{GRAPH_BASE}/{midia['id']}/comments",
                params={"fields": "id,text,username,replies{id}", "access_token": IG_ACCESS_TOKEN},
            )
            if r_com.status_code != 200:
                continue

            for com in r_com.json().get("data", []):
                cid = com["id"]
                if cid in respondidos:
                    continue
                if com.get("replies", {}).get("data"):
                    respondidos.add(cid)
                    continue
                texto = com.get("text", "")
                autor = com.get("username", "seguidor")
                if not texto.strip():
                    continue

                resposta = gerar_resposta_comentario(texto, "Instagram", autor)
                r_rep = client.post(
                    f"{GRAPH_BASE}/{cid}/replies",
                    data={"message": resposta, "access_token": IG_ACCESS_TOKEN},
                )
                if r_rep.status_code == 200:
                    respondidos.add(cid)
                    total_novos += 1
                    log(f"Respondido comentário Instagram de @{autor}.")

    historico["instagram"] = sorted(respondidos)[-500:]
    return total_novos


def processar_tarefa_pendente() -> None:
    tarefa = carregar_json(TAREFA_PATH, {})
    if tarefa.get("status") != "pendente":
        log(f"Nenhuma tarefa pendente (status atual: {tarefa.get('status', 'vazio')}).")
        return

    tarefa["status"] = "processando"
    tarefa["atualizado_em"] = utc_now_iso()
    salvar_json(TAREFA_PATH, tarefa)

    try:
        tipo = tarefa.get("tipo", "video")
        acordar_hf_space()

        if tipo == "imagem":
            largura = int(tarefa.get("largura", 1024))
            altura = int(tarefa.get("altura", 1024))
            destino = SAIDA_DIR / f"{tarefa.get('id', 'arte')}.png"
            chamar_geracao_hf(
                "/gerar-imagem",
                {"prompt": tarefa.get("tema", ""), "largura": largura, "altura": altura},
                destino,
            )
            tarefa["status"] = "concluido"
            tarefa["arquivo_gerado"] = destino.as_posix()
        else:
            pacote = gerar_pacote_editorial_e_roteiro(tarefa)
            seo = {
                "titulo": pacote.get("titulo", tarefa.get("tema", "")),
                "gancho": pacote.get("gancho", ""),
                "legenda": pacote.get("legenda", ""),
                "hashtags": pacote.get("hashtags", []),
            }
            cenas = pacote.get("cenas") or tarefa.get("roteiro") or []
            tarefa["seo"] = seo
            tarefa["roteiro"] = cenas

            destino_mp4 = SAIDA_DIR / f"{tarefa.get('id', 'video')}.mp4"
            chamar_geracao_hf(
                "/gerar-video",
                {
                    "formato": tarefa.get("formato", "curto"),
                    "titulo": seo["titulo"],
                    "voz_tts": tarefa.get("voz_tts", "pt-BR-FranciscaNeural"),
                    "estilo_visual": tarefa.get("estilo_visual", "editorial cinematográfico"),
                    "cenas": cenas,
                },
                destino_mp4,
            )

            resultados: dict[str, Any] = {}
            if tarefa.get("publicar_youtube", True):
                resultados["youtube_video_id"] = publicar_youtube(
                    destino_mp4, seo, tarefa.get("formato", "curto")
                )
            if tarefa.get("publicar_instagram", True):
                resultados["instagram_media_id"] = publicar_instagram(
                    destino_mp4, seo, tarefa.get("formato", "curto")
                )

            tarefa["publicacao"] = resultados
            tarefa["arquivo_gerado"] = destino_mp4.as_posix()
            tarefa["status"] = "concluido"

    except Exception as exc:
        log(f"Falha ao processar tarefa: {exc}")
        tarefa["status"] = "erro"
        tarefa["erro"] = str(exc)[:600]
    finally:
        tarefa["atualizado_em"] = utc_now_iso()
        salvar_json(TAREFA_PATH, tarefa)


def monitorar_comentarios() -> None:
    historico = carregar_json(HISTORICO_COMENTARIOS_PATH, {"youtube": [], "instagram": []})
    yt = responder_comentarios_youtube(historico)
    ig = responder_comentarios_instagram(historico)
    salvar_json(HISTORICO_COMENTARIOS_PATH, historico)
    log(f"Monitoramento finalizado — YouTube: {yt} novas respostas | Instagram: {ig} novas respostas.")


def main() -> None:
    log(f"Iniciando bot principal (modo: {MODO_EXECUCAO}).")
    if MODO_EXECUCAO in ("auto", "tarefa"):
        processar_tarefa_pendente()
    if MODO_EXECUCAO in ("auto", "comentarios"):
        monitorar_comentarios()


if __name__ == "__main__":
    main()
