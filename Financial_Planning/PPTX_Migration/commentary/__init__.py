"""LLM-written deck commentary (plan 0008).

The adapter computes every figure and writes a template sentence for each
commentary token. When DECK_COMMENTARY_MODE=llm, rewrite.rewrite() asks a
deepagents agent to reword those sentences, one skill per deck section
(skills/<name>/SKILL.md), and guard.check() rejects any sentence that cites a
figure the facts do not contain. A rejected or missing sentence keeps its
template text, so the deck always builds.
"""
