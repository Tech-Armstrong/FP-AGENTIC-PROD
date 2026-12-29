"""POST /financial-plan/ppt-v2 -- the 49-slide Goal Based Planning deck.

Takes the workflow_state a prior Make plan run returned (the same body as the
existing /financial-plan/ppt) and returns the deck built by deck.build_deck.
The existing endpoint is untouched; both run side by side until the switch.
"""

from __future__ import annotations

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel

from .deck import DeckError, build_deck

PPTX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.presentationml.presentation"

router = APIRouter(tags=["financial-plan"])


class Advisor(BaseModel):
    name: str | None = None
    designation: str | None = None
    email: str | None = None


class PptV2Request(BaseModel):
    workflow_state: dict
    # "pptx" (default) or "pdf". PDF export needs PowerPoint on the server.
    format: str = "pptx"
    advisor: Advisor | None = None
    # "template" or "llm" (plan 0008). Omitted: DECK_COMMENTARY_MODE decides.
    commentary: str | None = None


@router.post("/financial-plan/ppt-v2")
def generate_ppt_v2(req: PptV2Request) -> Response:
    """Build the 49-slide deck from a prior Make plan workflow_state."""
    if not req.workflow_state:
        raise HTTPException(status_code=400, detail="workflow_state is required")
    fmt = req.format.lower()
    if fmt not in ("pptx", "pdf"):
        raise HTTPException(status_code=400, detail="format must be 'pptx' or 'pdf'")
    try:
        deck = build_deck(req.workflow_state, pdf=fmt == "pdf",
                          advisor=req.advisor.model_dump() if req.advisor else None,
                          commentary=req.commentary)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except DeckError as exc:
        raise HTTPException(status_code=500, detail=f"Deck generation failed:\n{exc}") from exc

    if fmt == "pdf":
        if not deck.pdf:
            raise HTTPException(status_code=503, detail="PDF export is unavailable on this server")
        content, media, ext = deck.pdf, "application/pdf", "pdf"
    else:
        content, media, ext = deck.pptx, PPTX_MEDIA_TYPE, "pptx"
    c = deck.commentary
    reasons = c.get("fallback", {})
    protected = sum(reason == "calculated plan statement" for reason in reasons.values())
    return Response(
        content=content,
        media_type=media,
        headers={
            "Content-Disposition": f'attachment; filename="{deck.name}_goal_based_plan.{ext}"',
            "X-Deck-Commentary": f"{c.get('mode', 'template')}; llm={len(c.get('llm', []))}; "
                                 f"fallback={len(reasons) - protected}; protected={protected}",
        },
    )


class DeckPreviewRequest(BaseModel):
    workflow_state: dict


@router.post("/financial-plan/deck-preview")
def get_deck_preview(req: DeckPreviewRequest) -> dict:
    """Figures of the deck's first five slides, for the dashboard's plan review."""
    if not req.workflow_state:
        raise HTTPException(status_code=400, detail="workflow_state is required")
    try:
        # Imported here: the renderer package needs lxml, and a missing package must
        # not take the PPT route above down with it.
        from .preview import deck_preview
    except ImportError as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Plan overview unavailable: {exc}. Install backend/requirements.txt in the API's Python.",
        ) from exc
    try:
        return deck_preview(req.workflow_state)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
