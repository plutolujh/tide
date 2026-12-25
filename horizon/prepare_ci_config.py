#!/usr/bin/env python3
"""Prepare Horizon's CI config from its GitHub template.

Takes Horizon's `data/config.github.json` as the base -- it already carries
the source list, profile settings and thresholds -- and rewrites only the
`ai` section so the run uses MiniMax (the provider tide's own sync already
uses) with Gemini as an automatic fallback.

    python prepare_ci_config.py <horizon-checkout>

Writes `<horizon-checkout>/data/config.json`.

Why MiniMax: the tide GitHub environment (`tideenv`) already holds
MINIMAX_API_KEY and GEMINI_API_KEY. The template's DeepSeek key is not
there, so a config that asks for DEEPSEEK_API_KEY fails the first AI call.

Why the OpenAI-compatible endpoint: the OpenAI SDK sends
`Authorization: Bearer <key>`, which is the header MiniMax expects. The
Anthropic SDK would send `x-api-key` instead, which MiniMax's Anthropic-
compatible endpoint does not document. Horizon already special-cases
MiniMax over the OpenAI-compatible path -- it omits `response_format` and
clamps temperature to (0, 1] -- so this is the well-trodden route.

Endpoint and model can be overridden for a different account region:

    HORIZON_MINIMAX_BASE_URL=https://api.minimax.io/v1
    HORIZON_MINIMAX_MODEL=MiniMax-M3.1-Flash
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path


DEFAULT_BASE_URL = "https://api.minimaxi.com/v1"
DEFAULT_MODEL = "MiniMax-M2.7"


def build_ai_config() -> dict:
    """Return the `ai` section, matching Horizon's AIConfig schema."""
    base_url = os.environ.get("HORIZON_MINIMAX_BASE_URL", DEFAULT_BASE_URL).strip()
    model = os.environ.get("HORIZON_MINIMAX_MODEL", DEFAULT_MODEL).strip()
    fallback = os.environ.get("HORIZON_FALLBACK_PROVIDER", "gemini").strip()

    # Low-concurrency mode for MiniMax token plans: the 429 we hit at
    # concurrency 5 was "已达到 Token Plan 速率限制". One request in flight
    # plus a 2s pause keeps us under the per-minute limit at the cost of a
    # slower run (tens of minutes instead of minutes). Overridable per run:
    #     HORIZON_ANALYSIS_CONCURRENCY=1 HORIZON_ENRICHMENT_CONCURRENCY=1
    #     HORIZON_THROTTLE_SEC=2
    ai = {
        "provider": "minimax",
        "model": model,
        "base_url": base_url,
        "api_key_env": "MINIMAX_API_KEY",
        "temperature": 0.3,
        "max_tokens": 8192,
        "throttle_sec": float(
            os.environ.get("HORIZON_THROTTLE_SEC", "2").strip() or "2"
        ),
        "languages": ["zh", "en"],
        "analysis_concurrency": int(
            os.environ.get("HORIZON_ANALYSIS_CONCURRENCY", "1").strip() or "1"
        ),
        "enrichment_concurrency": int(
            os.environ.get("HORIZON_ENRICHMENT_CONCURRENCY", "1").strip() or "1"
        ),
    }
    if fallback:
        # Horizon falls back on 401/402/403/429/5xx and on empty responses.
        # Gemini's key env is GOOGLE_API_KEY; the workflow maps GEMINI_API_KEY
        # onto it so the tideenv secret name works unchanged.
        ai["provider_chain"] = f"minimax,{fallback}"
    return ai


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("usage: prepare_ci_config.py <horizon-checkout>")

    horizon = Path(sys.argv[1]).expanduser().resolve()
    template = horizon / "data" / "config.github.json"
    target = horizon / "data" / "config.json"

    if not template.is_file():
        raise SystemExit(f"missing template: {template}")

    config = json.loads(template.read_text(encoding="utf-8"))
    config["ai"] = build_ai_config()

    # The feed pipeline publishes to tide, not to Feishu. A webhook here would
    # deliver the same digest twice, and HORIZON_WEBHOOK_URL is not in tideenv.
    webhook = config.get("webhook")
    if isinstance(webhook, dict):
        webhook["enabled"] = False

    target.write_text(
        json.dumps(config, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"Wrote {target}")
    print(f"  provider : {config['ai']['provider']}")
    print(f"  model    : {config['ai']['model']}")
    print(f"  base_url : {config['ai']['base_url']}")
    print(f"  chain    : {config['ai'].get('provider_chain', '(none)')}")
    print(f"  webhook  : {webhook.get('enabled') if isinstance(webhook, dict) else 'n/a'}")


if __name__ == "__main__":
    main()
