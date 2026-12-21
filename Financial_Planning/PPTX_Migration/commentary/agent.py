"""The deepagents agent that writes deck commentary, one call per deck.

Verified against deepagents 0.7.38 (plan 0008, revision 2):
- create_deep_agent(model=<BaseChatModel>, skills=[...], response_format=...).
- Skills are passed per invoke as {"files": {"/skills/<name>/SKILL.md": create_file_data(text)}}
  with the default StateBackend; the agent reads only the skills it needs.
- The typed result is result["structured_response"].
- With StateBackend the agent's file tools write only to in-graph state, never to disk.

Uses the AZURE_API_* env set, like the planning workflow's LLM nodes.
"""

from __future__ import annotations

import json
import os
from functools import lru_cache
from pathlib import Path

from pydantic import BaseModel

SKILLS_DIR = Path(__file__).resolve().parent / "skills"

# house-style applies to every key, so it is not left to progressive
# disclosure: in a live run the agent read every section skill it needed but
# skipped house-style, and copied the template sentences verbatim. Its text is
# put straight into the system prompt instead; the file stays the place to
# edit it.
HOUSE_STYLE = "house-style"

SYSTEM_PROMPT_HEAD = (
    "You write short commentary sentences for slides in a client's financial plan. "
    "For each section in the request, read that section's skill before writing its keys. "
    "Preserve shortfalls, optional amounts and conditions. Never infer funding sources, "
    "tax treatment, adequate cover, certain returns or affordability. Stay within max_chars for each key. "
    "Use only that section's facts. Copy every figure exactly as written there; never calculate, "
    "round or convert a number. Return one item per key requested, nothing else.\n\n"
)


def _house_style() -> str:
    text = (SKILLS_DIR / HOUSE_STYLE / "SKILL.md").read_text(encoding="utf-8")
    return text.split("---", 2)[2].strip() if text.startswith("---") else text  # drop frontmatter


def system_prompt() -> str:
    return SYSTEM_PROMPT_HEAD + _house_style()


class CommentaryItem(BaseModel):
    key: str   # a token name, or "loan[0].comment" style for row fields
    text: str


class DeckCommentary(BaseModel):
    items: list[CommentaryItem]


def _model():
    from langchain_openai import AzureChatOpenAI

    key, base = os.getenv("AZURE_API_KEY"), os.getenv("AZURE_API_BASE")
    if not key or not base:
        raise RuntimeError("AZURE_API_KEY / AZURE_API_BASE are not set")
    return AzureChatOpenAI(
        api_key=key,
        azure_endpoint=base,
        api_version=os.getenv("AZURE_API_VERSION", "2024-08-01-preview"),
        azure_deployment=os.getenv("AZURE_DEPLOYMENT_NAME", "gpt-4o"),
        temperature=0.2,
        timeout=45,
        max_retries=4,
    )


@lru_cache(maxsize=1)
def get_agent():
    from deepagents import create_deep_agent

    return create_deep_agent(
        model=_model(),
        system_prompt=system_prompt(),
        skills=["/skills/"],
        response_format=DeckCommentary,
    )


@lru_cache(maxsize=1)
def load_skill_files() -> dict:
    from deepagents.backends.utils import create_file_data

    return {f"/skills/{p.parent.name}/SKILL.md": create_file_data(p.read_text(encoding="utf-8"))
            for p in sorted(SKILLS_DIR.glob("*/SKILL.md")) if p.parent.name != HOUSE_STYLE}


def write_deck(requests: dict[str, dict]) -> dict[str, str]:
    """One agent call for the whole deck.

    requests is {skill_name: {"keys": [...], "facts": {...}}}; returns {key: text}.
    """
    result = get_agent().invoke(
        {"messages": [{"role": "user",
                       "content": "Write every key below. " + json.dumps({"sections": requests}, ensure_ascii=False)}],
         "files": load_skill_files()},
        config={"recursion_limit": 40},
    )
    out = result.get("structured_response")
    if out is None:
        raise RuntimeError("agent returned no structured_response")
    return {item.key: item.text for item in out.items}
