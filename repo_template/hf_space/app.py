"""
Serviço FastAPI sob demanda para Hugging Face Spaces (CPU Basic gratuito).
Fica em suspensão automática quando ocioso e acorda ao receber requisições HTTP
do GitHub Actions. Gera imagens PNG gratuitas e monta vídeos MP4 com narração
em português (edge-tts), legendas queimadas (.srt) e zoom suave (Ken Burns).
"""

from __future__ import annotations

import asyncio
import base64
import gc
import math
import os
import shutil
import subprocess
import tempfile
import textwrap
import urllib.parse
import uuid
from pathlib import Path
from typing import Literal, Optional

import edge_tts
import httpx
from fastapi import BackgroundTasks, FastAPI, Header, HTTPException
from fastapi.responses import FileResponse, JSONResponse
from PIL import Image, ImageDraw, ImageFont, ImageOps
from pydantic import BaseModel, Field

APP_VERSION = "1.0.0"
SPACE_SECRET = os.environ.get("SPACE_API_TOKEN", "").strip()
POLLINATIONS_BASE = "https://image.pollinations.ai/prompt"

FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
]

app = FastAPI(
    title="Estúdio Fluxo — Gerador Visual Sob Demanda",
    version=APP_VERSION,
    description="API gratuita para geração de PNG e montagem de MP4 (9:16 e 16:9).",
)


class CenaItem(BaseModel):
    narracao: str = Field(..., min_length=2, max_length=1200)
    prompt_visual: str = Field(..., min_length=3, max_length=800)
    duracao_minima: float = Field(default=3.0, ge=1.5, le=20.0)


class ImageRequest(BaseModel):
    prompt: str = Field(..., min_length=3, max_length=1000)
    largura: int = Field(default=1024, ge=512, le=1920)
    altura: int = Field(default=1024, ge=512, le=1920)
    seed: Optional[int] = Field(default=None, ge=0, le=99999999)


class VideoRequest(BaseModel):
    formato: Literal["curto", "longo"] = "curto"
    titulo: str = Field(default="Vídeo Automático", max_length=160)
    voz_tts: str = Field(default="pt-BR-FranciscaNeural")
    velocidade_tts: str = Field(default="+4%")
    estilo_visual: str = Field(default="editorial cinematográfico, luz natural")
    cenas: list[CenaItem] = Field(..., min_length=1, max_length=16)


def _verificar_autorizacao(authorization: Optional[str]) -> None:
    if not SPACE_SECRET:
        return
    if not authorization or authorization != f"Bearer {SPACE_SECRET}":
        raise HTTPException(status_code=401, detail="Token Bearer inválido.")


def _remover_diretorio(caminho: str) -> None:
    shutil.rmtree(caminho, ignore_errors=True)
    gc.collect()


def _carregar_fonte(tamanho: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for path in FONT_CANDIDATES:
        if os.path.exists(path):
            return ImageFont.truetype(path, tamanho)
    return ImageFont.load_default()


def _gerar_card_fallback(
    prompt: str,
    largura: int,
    altura: int,
    destino: Path,
) -> Path:
    """Fallback visual editorial local caso o provedor gratuito esteja temporariamente ocupado."""
    img = Image.new("RGB", (largura, altura), (15, 23, 42))
    draw = ImageDraw.Draw(img)

    for y in range(altura):
        t = y / max(altura - 1, 1)
        r = int(15 + (30 - 15) * t)
        g = int(23 + (41 - 23) * t)
        b = int(42 + (79 - 42) * t)
        draw.line([(0, y), (largura, y)], fill=(r, g, b))

    margem = int(min(largura, altura) * 0.08)
    draw.rectangle(
        [margem, margem, largura - margem, altura - margem],
        outline=(59, 130, 246),
        width=max(2, int(min(largura, altura) * 0.004)),
    )

    fonte = _carregar_fonte(max(26, int(min(largura, altura) * 0.042)))
    linhas = textwrap.wrap(prompt[:240], width=28 if altura > largura else 46)
    bloco = "\n".join(linhas[:8])
    draw.multiline_text(
        (largura // 2, altura // 2),
        bloco,
        font=fonte,
        fill=(248, 250, 252),
        anchor="mm",
        align="center",
        spacing=12,
    )
    img.save(destino, format="PNG")
    return destino


async def _gerar_imagem_gratuita(
    prompt: str,
    largura: int,
    altura: int,
    destino: Path,
    seed: Optional[int] = None,
) -> tuple[Path, str]:
    """Tenta gerar imagem via Pollinations (free tier, sem chave). Se falhar, cria cartão editorial."""
    seed_final = seed if seed is not None else uuid.uuid4().int % 999999
    encoded = urllib.parse.quote(prompt.strip())
    url = (
        f"{POLLINATIONS_BASE}/{encoded}"
        f"?width={largura}&height={altura}&seed={seed_final}&nologo=true&model=flux"
    )

    timeout = httpx.Timeout(90.0, connect=20.0)
    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=True) as client:
            resp = await client.get(url)
            content_type = resp.headers.get("content-type", "")
            if resp.status_code == 200 and content_type.startswith("image/") and len(resp.content) > 4096:
                destino.write_bytes(resp.content)
                with Image.open(destino) as raw:
                    ajustada = ImageOps.fit(raw.convert("RGB"), (largura, altura), method=Image.Resampling.LANCZOS)
                    ajustada.save(destino, format="PNG")
                return destino, "pollinations-flux"
    except Exception:
        pass

    _gerar_card_fallback(prompt, largura, altura, destino)
    return destino, "fallback-editorial"


async def _sintetizar_audio_e_legendas(
    texto: str,
    voz: str,
    velocidade: str,
    caminho_audio: Path,
) -> list[tuple[float, float, str]]:
    """Gera áudio MP3 via edge-tts e retorna timestamps de palavras/frases para legenda."""
    communicate = edge_tts.Communicate(text=texto, voice=voz, rate=velocidade)
    palavras: list[tuple[float, float, str]] = []

    with open(caminho_audio, "wb") as audio_file:
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                audio_file.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                inicio = chunk["offset"] / 10_000_000.0
                duracao = chunk["duration"] / 10_000_000.0
                palavras.append((inicio, inicio + max(duracao, 0.12), chunk["text"]))

    return palavras


def _obter_duracao_audio(caminho_audio: Path) -> float:
    cmd = [
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        str(caminho_audio),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=True)
    return max(0.5, float(res.stdout.strip()))


def _formatar_tempo_srt(segundos: float) -> str:
    ms_total = max(0, int(round(segundos * 1000)))
    horas = ms_total // 3_600_000
    minutos = (ms_total % 3_600_000) // 60_000
    segs = (ms_total % 60_000) // 1000
    ms = ms_total % 1000
    return f"{horas:02d}:{minutos:02d}:{segs:02d},{ms:03d}"


def _construir_srt_da_cena(
    texto: str,
    palavras: list[tuple[float, float, str]],
    offset_global: float,
    duracao_cena: float,
    palavras_por_bloco: int = 5,
) -> list[tuple[float, float, str]]:
    if palavras:
        blocos: list[tuple[float, float, str]] = []
        for i in range(0, len(palavras), palavras_por_bloco):
            grupo = palavras[i : i + palavras_por_bloco]
            inicio = offset_global + grupo[0][0]
            fim = offset_global + min(grupo[-1][1], duracao_cena)
            frase = " ".join(p[2] for p in grupo).strip()
            if frase:
                blocos.append((inicio, max(inicio + 0.25, fim), frase))
        return blocos

    pedacos = textwrap.wrap(texto.strip(), width=28)
    if not pedacos:
        return []
    passo = duracao_cena / len(pedacos)
    return [
        (offset_global + i * passo, offset_global + (i + 1) * passo, pedaco)
        for i, pedaco in enumerate(pedacos)
    ]


def _renderizar_clipe_ken_burns(
    imagem: Path,
    audio: Path,
    saida: Path,
    largura: int,
    altura: int,
    duracao: float,
    zoom_in: bool,
    fps: int = 24,
) -> None:
    """Renderiza clipe H.264 + AAC com zoom suave Ken Burns usando ffmpeg."""
    total_frames = max(int(math.ceil(duracao * fps)), fps)
    taxa_zoom = "min(zoom+0.0009,1.12)" if zoom_in else "if(eq(on,1),1.12,max(1.0,zoom-0.0009))"

    filtro = (
        f"scale={largura * 2}:{altura * 2}:force_original_aspect_ratio=increase,"
        f"crop={largura * 2}:{altura * 2},"
        f"zoompan=z='{taxa_zoom}':"
        f"x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':"
        f"d={total_frames}:s={largura}x{altura}:fps={fps},"
        f"format=yuv420p"
    )

    cmd = [
        "ffmpeg",
        "-y",
        "-loop",
        "1",
        "-i",
        str(imagem),
        "-i",
        str(audio),
        "-vf",
        filtro,
        "-t",
        f"{duracao:.3f}",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "23",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-ar",
        "44100",
        "-ac",
        "2",
        "-shortest",
        str(saida),
    ]
    subprocess.run(cmd, check=True, capture_output=True)


def _concatenar_e_legendar(
    clipes: list[Path],
    srt_path: Path,
    saida_final: Path,
    lista_concat: Path,
    formato: str,
) -> None:
    conteudo_lista = "\n".join(f"file '{clipe.as_posix()}'" for clipe in clipes)
    lista_concat.write_text(conteudo_lista, encoding="utf-8")

    unido = saida_final.parent / "unido_sem_legenda.mp4"
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(lista_concat),
            "-c",
            "copy",
            str(unido),
        ],
        check=True,
        capture_output=True,
    )

    tamanho_fonte = 18 if formato == "curto" else 22
    margem_vertical = 180 if formato == "curto" else 56
    estilo_srt = (
        f"FontName=DejaVu Sans,FontSize={tamanho_fonte},Bold=1,"
        f"PrimaryColour=&H00FFFFFF,OutlineColour=&H000F172A,"
        f"BorderStyle=1,Outline=2,Shadow=1,Alignment=2,MarginV={margem_vertical}"
    )
    caminho_srt_escapado = srt_path.as_posix().replace(":", "\\:")

    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-i",
            str(unido),
            "-vf",
            f"subtitles='{caminho_srt_escapado}':force_style='{estilo_srt}'",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "23",
            "-movflags",
            "+faststart",
            "-c:a",
            "copy",
            str(saida_final),
        ],
        check=True,
        capture_output=True,
    )


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "version": APP_VERSION}


@app.get("/")
def root() -> dict[str, str]:
    return {
        "servico": "Estúdio Fluxo — Gerador Visual Sob Demanda",
        "endpoints": "/health, /gerar-imagem, /gerar-video",
    }


@app.post("/gerar-imagem")
async def gerar_imagem(
    req: ImageRequest,
    background_tasks: BackgroundTasks,
    authorization: Optional[str] = Header(default=None),
) -> FileResponse:
    _verificar_autorizacao(authorization)
    workdir = Path(tempfile.mkdtemp(prefix="ef_img_"))
    background_tasks.add_task(_remover_diretorio, str(workdir))

    destino = workdir / "imagem.png"
    _, provedor = await _gerar_imagem_gratuita(
        prompt=req.prompt,
        largura=req.largura,
        altura=req.altura,
        destino=destino,
        seed=req.seed,
    )

    return FileResponse(
        path=str(destino),
        media_type="image/png",
        filename="imagem_gerada.png",
        headers={"X-Visual-Provider": provedor},
    )


@app.post("/gerar-video")
async def gerar_video(
    req: VideoRequest,
    background_tasks: BackgroundTasks,
    authorization: Optional[str] = Header(default=None),
) -> FileResponse:
    _verificar_autorizacao(authorization)
    workdir = Path(tempfile.mkdtemp(prefix="ef_vid_"))
    background_tasks.add_task(_remover_diretorio, str(workdir))

    # Dimensões otimizadas para CPU gratuita com excelente nitidez em Reels/Shorts e YouTube
    if req.formato == "curto":
        largura, altura = 720, 1280
        limite_total = 60.0
    else:
        largura, altura = 1280, 720
        limite_total = 600.0

    clipes: list[Path] = []
    todos_blocos_srt: list[tuple[float, float, str]] = []
    offset_global = 0.0

    for idx, cena in enumerate(req.cenas):
        if offset_global >= limite_total:
            break

        img_path = workdir / f"cena_{idx:02d}.png"
        audio_path = workdir / f"cena_{idx:02d}.mp3"
        clip_path = workdir / f"clipe_{idx:02d}.mp4"

        prompt_completo = f"{cena.prompt_visual}, {req.estilo_visual}"
        _, palavras = await asyncio.gather(
            _gerar_imagem_gratuita(prompt_completo, largura, altura, img_path),
            _sintetizar_audio_e_legendas(cena.narracao, req.voz_tts, req.velocidade_tts, audio_path),
        )
        duracao = max(cena.duracao_minima, _obter_duracao_audio(audio_path))
        if offset_global + duracao > limite_total:
            duracao = max(1.5, limite_total - offset_global)

        todos_blocos_srt.extend(
            _construir_srt_da_cena(
                texto=cena.narracao,
                palavras=palavras,
                offset_global=offset_global,
                duracao_cena=duracao,
                palavras_por_bloco=4 if req.formato == "curto" else 7,
            )
        )

        await asyncio.to_thread(
            _renderizar_clipe_ken_burns,
            img_path,
            audio_path,
            clip_path,
            largura,
            altura,
            duracao,
            idx % 2 == 0,
        )
        clipes.append(clip_path)
        offset_global += duracao

    if not clipes:
        raise HTTPException(status_code=400, detail="Nenhuma cena válida foi processada.")

    srt_lines: list[str] = []
    for n, (ini, fim, texto) in enumerate(todos_blocos_srt, start=1):
        srt_lines.append(f"{n}\n{_formatar_tempo_srt(ini)} --> {_formatar_tempo_srt(fim)}\n{texto}\n")

    srt_path = workdir / "legendas.srt"
    srt_path.write_text("\n".join(srt_lines), encoding="utf-8")

    saida_final = workdir / "video_final.mp4"
    lista_concat = workdir / "concat.txt"

    await asyncio.to_thread(
        _concatenar_e_legendar,
        clipes,
        srt_path,
        saida_final,
        lista_concat,
        req.formato,
    )

    nome_arquivo = f"estudio_fluxo_{req.formato}.mp4"
    return FileResponse(
        path=str(saida_final),
        media_type="video/mp4",
        filename=nome_arquivo,
        headers={
            "X-Video-Format": req.formato,
            "X-Video-Duration": f"{offset_global:.2f}",
        },
    )
