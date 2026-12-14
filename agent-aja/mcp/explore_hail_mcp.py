"""
Explore Hail's tools for Aja (an MCP server): what Aja can look up on the platform.

It only READS, from the platform's own API (the backend), so Aja answers from the real catalogue
instead of from memory. Tools that change data (bookings) are not here yet.

  python explore_hail_mcp.py            serves http://127.0.0.1:9000/mcp
  EH_API_URL   where the backend answers   (default http://127.0.0.1:3000)
  EH_MCP_PORT  this server's port          (default 9000)
  EH_MCP_HOST  the address it listens on   (default 127.0.0.1; 0.0.0.0 inside a container)

Then in agent/.env:  MCP_URL=http://127.0.0.1:9000/mcp
"""

import os
from typing import Any

import httpx
from mcp.server.mcpserver import MCPServer
from mcp.types import ToolAnnotations

API = os.getenv("EH_API_URL", "http://127.0.0.1:3000").rstrip("/")
PORT = int(os.getenv("EH_MCP_PORT", "9000"))
HOST = os.getenv("EH_MCP_HOST", "127.0.0.1")
MAX_ITEMS = 10
READ = ToolAnnotations(readOnlyHint=True, openWorldHint=False)

mcp = MCPServer(
    "explore-hail",
    instructions="Explore Hail: tourism in Hail Region. Look things up with these tools; never invent places, prices or ratings.",
)


async def _get(path: str) -> list[dict[str, Any]]:
    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.get(f"{API}{path}")
        response.raise_for_status()
        data = response.json()
    return data if isinstance(data, list) else []


def _matches(row: dict[str, Any], words: str, fields: tuple[str, ...]) -> bool:
    if not words.strip():
        return True
    text = " ".join(str(row.get(f) or "") for f in fields).lower()
    return all(word in text for word in words.lower().split())


def _entry(price: Any) -> dict[str, str]:
    """An entry price in words. A free place says «free» / «مجاني», never «0 SAR»."""
    try:
        amount = float(price)
    except (TypeError, ValueError):
        return {"entry": "not listed", "entry_ar": "غير محدد"}
    if amount <= 0:
        return {"entry": "free", "entry_ar": "مجاني"}
    return {"entry": f"{amount:g} SAR", "entry_ar": f"{amount:g} ريال"}


# A hotel's price on the platform is its general range. The room price at booking comes from the booking form,
# so the model is told that here, next to the number, where it cannot miss it.
HOTEL_PRICE_NOTE = (
    "General price range of the hotel on the platform. The price for a booking is shown when the guest "
    "reserves, so it can differ: say so."
)


def _short(text: Any, limit: int = 220) -> str:
    text = " ".join(str(text or "").split())
    return text if len(text) <= limit else text[: limit - 1] + "…"


@mcp.tool(
    title="معالم حائل السياحية",
    annotations=READ,
    description=(
        "Lists tourist attractions in Hail Region from the platform: name (English and Arabic), category, "
        "rating, entry price (or free), short description and a map link. Use for any question about places to "
        "visit, what to see, historical or nature sites, or the price or rating of a place. `search` matches "
        "the name, description or category (Arabic or English); `category` is for example historical or nature."
    ),
)
async def list_attractions(search: str = "", category: str = "", limit: int = MAX_ITEMS) -> dict[str, Any]:
    rows = await _get("/api/attractions")
    rows = [r for r in rows if _matches(r, search, ("name", "name_ar", "description", "description_ar", "category"))]
    if category.strip():
        rows = [r for r in rows if category.strip().lower() in str(r.get("category") or "").lower()]
    rows.sort(key=lambda r: float(r.get("rating") or 0), reverse=True)
    shown = rows[: max(1, min(int(limit), MAX_ITEMS))]
    return {
        "total": len(rows),
        "attractions": [
            {
                "name": r.get("name"),
                "name_ar": r.get("name_ar"),
                "category": r.get("category"),
                "rating": r.get("rating"),
                **_entry(r.get("price")),
                "description": _short(r.get("description")),
                "description_ar": _short(r.get("description_ar")),
                "map": r.get("google_map_url"),
            }
            for r in shown
        ],
    }


@mcp.tool(
    title="خدمات حائل (فنادق ومطاعم وغيرها)",
    annotations=READ,
    description=(
        "Lists services in Hail Region from the platform: hotels, restaurants and similar providers, with name "
        "(English and Arabic), type, rating, price, short description, location and contact. Use for questions about where to "
        "stay or eat, prices, or how to contact a provider. `type` is for example hotel or restaurant; "
        "`search` matches the name, location or description."
    ),
)
async def list_services(search: str = "", type: str = "", limit: int = MAX_ITEMS) -> dict[str, Any]:
    rows = await _get("/api/services")
    rows = [r for r in rows if _matches(r, search, ("name", "nameAr", "description", "location", "locationAr", "typeLabel", "typeLabelAr"))]
    if type.strip():
        wanted = type.strip().lower()
        rows = [r for r in rows if wanted in f"{r.get('type', '')} {r.get('typeLabel', '')} {r.get('typeLabelAr', '')}".lower()]
    rows.sort(key=lambda r: float(r.get("rating") or 0), reverse=True)
    shown = rows[: max(1, min(int(limit), MAX_ITEMS))]
    return {
        "total": len(rows),
        "services": [
            {
                "name": r.get("name"),
                "name_ar": r.get("nameAr"),
                "type": r.get("type"),
                "type_ar": r.get("typeLabelAr"),
                "rating": r.get("rating"),
                "price": r.get("price"),
                "price_ar": r.get("priceAr"),
                **({"price_note": HOTEL_PRICE_NOTE} if r.get("type") == "hotel" else {}),
                "description": _short(r.get("description")),
                "description_ar": _short(r.get("descriptionAr")),
                "location": r.get("location"),
                "location_ar": r.get("locationAr"),
                "contact": r.get("contact"),
            }
            for r in shown
        ],
    }


@mcp.tool(
    title="شرح المنصة",
    annotations=READ,
    description="Explains what Explore Hail is and what Aja can look up. Use when asked what the platform or Aja is for.",
)
async def explain_platform() -> str:
    return (
        "اكسبلور حائل منصة سياحية ذكية لمنطقة حائل. أقدر أعرض لك المعالم السياحية (التاريخية والطبيعية) بتقييماتها "
        "وأسعارها، والخدمات مثل الفنادق والمطاعم مع تقييماتها وأسعارها وأماكنها وطرق التواصل. "
        "الحجز وخطط الرحلات من صفحات المنصة نفسها."
    )


if __name__ == "__main__":
    mcp.run("streamable-http", host=HOST, port=PORT)
