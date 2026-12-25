#!/usr/bin/env python3
"""Run Horizon's staged pipeline and export enriched items as a tide-compatible feed.

Runs inside the Horizon checkout (or any directory with HORIZON_PATH set):

    HORIZON_PATH=/path/to/Horizon \
    uv run --project /path/to/Horizon python /path/to/tide/horizon/export_tide_feed.py \
        --output /path/to/tide/horizon/feed.json

The output is a JSON object:

    {
      "generated_at": "...",
      "run_id": "...",
      "items": [
        {
          "title_en": "...",
          "title_zh": "...",
          "content_en": "...",
          "content_zh": "...",
          "original_url": "...",
          "score": 8.5,
          "profile": "tech-news",
          "source": "horizon",
          "tags": ["..."]
        }
      ]
    }

Only titles and content already produced by Horizon are exported; no extra AI
calls or credentials beyond Horizon's own config are needed here.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
import sys
import types
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# Resolve the Horizon checkout regardless of where this script lives.
def _resolve_horizon() -> Path:
    candidate = os.environ.get("HORIZON_PATH")
    if candidate:
        path = Path(candidate).expanduser().resolve()
    else:
        path = Path.cwd().resolve()
    if not (path / "src" / "mcp" / "service.py").is_file():
        raise SystemExit(
            f"Horizon src/ not found under {path}; set HORIZON_PATH to the Horizon checkout."
        )
    return path


HORIZON_PATH = _resolve_horizon()
# Horizon's hatchling config maps `src` as the top-level package, so its
# relative imports need the checkout root on sys.path. Under `uv run
# --project <horizon>` the package is already installed and importable; when
# the script runs outside that environment we register it ourselves.
if str(HORIZON_PATH) not in sys.path:
    sys.path.insert(0, str(HORIZON_PATH))
try:
    from src.mcp.service import HorizonPipelineService
except ImportError:
    src_pkg = types.ModuleType("src")
    src_pkg.__path__ = [str(HORIZON_PATH / "src")]
    src_pkg.__package__ = "src"
    src_pkg.__version__ = "2.0.0"
    sys.modules["src"] = src_pkg
    from src.mcp.service import HorizonPipelineService

_MARKDOWN_LINK_RE = re.compile(r"\[([^\]]+)\]\([^)]+\)")
_MARKDOWN_BOLD_RE = re.compile(r"\*\*(.+?)\*\*")
_MARKDOWN_HEADING_RE = re.compile(r"^#{1,6}\s*", re.MULTILINE)
_MARKDOWN_QUOTE_RE = re.compile(r"^>\s*", re.MULTILINE)
_MARKDOWN_LIST_RE = re.compile(r"^\s*[-*]\s+", re.MULTILINE)
_MULTI_NEWLINE_RE = re.compile(r"\n{3,}")

# Ensure both languages produce artifact blocks for tide's bilingual columns.
LANGUAGES = ["en", "zh"]


def _clean_text(text: str) -> str:
    return (
        _MARKDOWN_LINK_RE.sub(r"\1", text or "")
        .replace("`", "")
        .replace("<br>", "\n")
        .replace("<br/>", "\n")
        .replace("<br />", "\n")
    )


def _artifact_text(artifact: dict[str, Any] | None) -> tuple[str, str]:
    """Return (title, cleaned prose) from one localized ContentArtifact dict."""
    if not artifact:
        return "", ""
    title = _clean_text(artifact.get("title") or "").strip()
    blocks = artifact.get("blocks") or []
    parts: list[str] = []
    seen_titles: set[str] = set()
    for block in blocks:
        if not isinstance(block, dict):
            continue
        block_title = _clean_text(block.get("title") or "").strip()
        # Horizon uses CJK corner brackets around non-primary block titles in
        # every language; they add no information to the tide article body.
        block_title = block_title.strip("「」").strip()
        content = _clean_text(block.get("content") or "").strip()
        if not content:
            continue
        # The first primary block usually repeats the summary; avoid duplicating it.
        if block_title and block_title not in seen_titles:
            parts.append(f"{block_title}: {content}")
            seen_titles.add(block_title)
        else:
            parts.append(content)
    prose = "\n\n".join(parts)
    prose = _MARKDOWN_HEADING_RE.sub("", prose)
    prose = _MARKDOWN_QUOTE_RE.sub("", prose)
    prose = _MARKDOWN_LIST_RE.sub("", prose)
    prose = _MARKDOWN_BOLD_RE.sub(r"\1", prose)
    prose = _MULTI_NEWLINE_RE.sub("\n\n", prose).strip()
    return title, prose


def _service(args: argparse.Namespace) -> HorizonPipelineService:
    """Build the pipeline service, optionally against a custom run store."""
    if getattr(args, "runs_root", None):
        return HorizonPipelineService(runs_root=Path(args.runs_root).expanduser().resolve())
    return HorizonPipelineService()


def _item_to_row(item: dict[str, Any]) -> dict[str, Any] | None:
    processing = item.get("processing") or {}
    artifacts = processing.get("artifacts") or {}
    title_en, content_en = _artifact_text(artifacts.get("en"))
    title_zh, content_zh = _artifact_text(artifacts.get("zh"))

    # Fall back to the original title only when the artifact title is absent.
    original_title = _clean_text(item.get("title") or "").strip()
    title_en = title_en or original_title
    title_zh = title_zh or title_en

    url = item.get("url")
    if not url:
        return None

    analysis = processing.get("analysis") or {}
    classification = processing.get("classification") or {}
    return {
        "title_en": title_en,
        "title_zh": title_zh,
        "content_en": content_en,
        "content_zh": content_zh,
        "original_url": url,
        "score": analysis.get("score"),
        "profile": classification.get("profile"),
        "source": item.get("source_type"),
        "tags": analysis.get("tags") or [],
        "published_at": item.get("published_at"),
    }


def _rows(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Convert stored items into feed rows, dropping incomplete ones."""
    rows = []
    for item in items:
        row = _item_to_row(item)
        # tide needs both languages; an item missing either is not publishable.
        if row and row["content_en"] and row["content_zh"]:
            rows.append(row)
    return rows


async def _run(args: argparse.Namespace) -> dict[str, Any]:
    service = _service(args)
    config_path = None
    if args.config:
        config_path = str(Path(args.config).expanduser().resolve())
    pipeline = await service.run_pipeline(
        hours=args.hours,
        languages=LANGUAGES,
        threshold=args.threshold,
        config_path=config_path,
        enrich=True,
        topic_dedup=True,
    )
    run_id = pipeline["run_id"]
    stage = "enriched"
    if not service.run_store.has_stage(run_id, stage):
        stage = service.run_store.latest_stage(run_id) or "filtered"
    items = service.run_store.load_items(run_id, stage)

    rows = _rows(items)

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "run_id": run_id,
        "stage": stage,
        "items": rows,
    }


async def _run_from_existing(args: argparse.Namespace) -> dict[str, Any]:
    """Export a run that already exists in the MCP run store."""
    service = _service(args)
    stage = args.stage or service.run_store.latest_stage(args.run_id)
    if stage is None:
        raise SystemExit(f"run {args.run_id} has no usable stage")
    items = service.run_store.load_items(args.run_id, stage)

    rows = _rows(items)

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "run_id": args.run_id,
        "stage": stage,
        "items": rows,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hours", type=int, default=24)
    parser.add_argument("--threshold", type=float, default=None)
    parser.add_argument("--config", default=None, help="Optional config.json path")
    parser.add_argument("--run-id", default=None, help="Export an existing run instead of running the pipeline")
    parser.add_argument("--runs-root", default=None, help="Path to the MCP run store (default: <horizon>/data/mcp-runs)")
    parser.add_argument("--stage", default=None, help="Stage to read from an existing run (raw/scored/filtered/enriched)")
    parser.add_argument("--output", default=None, help="Write feed JSON to this path")
    args = parser.parse_args()

    if args.run_id:
        feed = asyncio.run(_run_from_existing(args))
    else:
        feed = asyncio.run(_run(args))
    text = json.dumps(feed, ensure_ascii=False, indent=2)
    if args.output:
        output = Path(args.output).expanduser().resolve()
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(text, encoding="utf-8")
        print(f"Exported {len(feed['items'])} items (run={feed['run_id']}) -> {output}")
    else:
        print(text)


if __name__ == "__main__":
    main()
