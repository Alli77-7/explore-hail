"""
The link to the platforms' MCP servers — the only place that knows MCP.

A session is opened for each request, carrying THAT person's identity, so the
MCP server acts as them and checks their permissions itself:
  - HTTP (mcp_url): the identity goes in the identity header
    (default `Authorization: Bearer <session token>`), the person's language
    («ar» / «en») in `Accept-Language`, and, when the platform sets an agent-key header
    (MCP_AGENT_KEY_HEADER), AJA_AGENT_KEY in it (for an MCP server that only answers its own agent).
  - stdio (mcp_command): the identity goes in the AJA_USER_TOKEN variable,
    the language in AJA_LANGUAGE.
The language lets a server label its buttons («افتح نشاطي» / «Open My activity»)
in the language the person is reading.

The agent opens its platform's one MCP (app/platforms.py). If several are ever opened at once their tools
are named «<platform>__<tool>» for the model, so two servers can never mix up a name, and one that is
down is left out. No MCP at all: Aja still talks, with no tools.
"""

import json
import logging
import os
import re
from contextlib import AsyncExitStack, asynccontextmanager
from dataclasses import dataclass, field
from typing import Any, AsyncIterator

from app import config, platforms
from app.platforms import Platform

logger = logging.getLogger(__name__)


@dataclass
class ToolInfo:
    name: str
    title: str
    description: str
    schema: dict
    read_only: bool
    # Tools whose work this one already does (a tool that runs several steps in order).
    covers: tuple[str, ...] = ()
    # One plain sentence for the card: what this step will do (shown when it has no values to list).
    plan: str = ""
    # Whose tool it is, and its name on that platform's server (when the model sees it under another).
    platform: str = ""
    remote: str = ""


@dataclass
class ToolResult:
    text: str
    data: Any = None
    is_error: bool = False


@dataclass
class McpLink:
    """Open sessions (or none). `tools` is what the model may use."""

    session: Any = None
    tools: dict[str, ToolInfo] = field(default_factory=dict)
    # platform id -> its session, when several are open
    sessions: dict[str, Any] = field(default_factory=dict)

    async def call(self, name: str, arguments: dict) -> ToolResult:
        info = self.tools.get(name)
        session = self.sessions.get(info.platform, self.session) if info else None
        if session is None:
            return ToolResult(text=f"Unknown tool: {name}", is_error=True)
        result = await session.call_tool(info.remote or name, arguments=arguments)
        texts = [getattr(block, "text", "") for block in result.content or []]
        text = "\n".join(part for part in texts if part)
        data = getattr(result, "structured_content", None) or getattr(result, "structuredContent", None)
        if data is None and text:
            try:
                data = json.loads(text)
            except ValueError:
                data = None
        is_error = bool(getattr(result, "is_error", None) or getattr(result, "isError", False))
        return ToolResult(text=text, data=data, is_error=is_error)


def is_read_only(name: str, annotations: Any, platform: Platform | None = None) -> bool:
    """Reads run at once; anything else waits for «موافق». The platform's lists win over the server."""
    confirm = platform.confirm_tools if platform else config.CONFIRM_TOOLS
    read_only = platform.read_only_tools if platform else config.READ_ONLY_TOOLS
    if name in confirm:
        return False
    if name in read_only:
        return True
    hint = getattr(annotations, "read_only_hint", None)
    if hint is None:
        hint = getattr(annotations, "readOnlyHint", False)
    return hint is True


def _tool_info(tool: Any, platform: Platform | None = None) -> ToolInfo:
    annotations = getattr(tool, "annotations", None)
    title = getattr(annotations, "title", None) or getattr(tool, "title", None) or tool.name
    meta = getattr(tool, "meta", None) or {}
    schema = getattr(tool, "input_schema", None) or getattr(tool, "inputSchema", None)
    return ToolInfo(
        name=tool.name,
        title=title,
        description=tool.description or "",
        schema=schema or {"type": "object", "properties": {}},
        read_only=is_read_only(tool.name, annotations, platform),
        covers=tuple(meta.get("covers") or ()),
        plan=str(meta.get("plan") or "")[:300],
        platform=platform.id if platform else "",
        remote=tool.name,
    )


def model_schemas(tools: dict[str, ToolInfo]) -> list[dict]:
    """The tools as the model sees them (OpenAI function calling)."""
    return [
        {
            "type": "function",
            "function": {
                "name": name,
                "description": (info.description or info.title)[:1024],
                "parameters": info.schema,
            },
        }
        for name, info in tools.items()
    ]


def exposed_name(platform_id: str, tool: str) -> str:
    """«<platform>__<tool>», in the characters function calling allows, at most 64 of them."""
    return re.sub(r"[^A-Za-z0-9_-]", "_", f"{platform_id}__{tool}")[:64]


@asynccontextmanager
async def _session(platform: Platform, token: str | None, language: str | None) -> AsyncIterator[Any]:
    from mcp import ClientSession

    if platform.mcp_url:
        from mcp.client.streamable_http import streamable_http_client
        from mcp.shared._httpx_utils import create_mcp_http_client

        headers = {}
        if token:
            value = f"Bearer {token}" if platform.identity_header.lower() == "authorization" else token
            headers[platform.identity_header] = value
        if language:
            headers["Accept-Language"] = language
        if platform.agent_key_header and platform.agent_key:
            headers[platform.agent_key_header] = platform.agent_key
        async with create_mcp_http_client(headers=headers) as http:
            async with streamable_http_client(platform.mcp_url, http_client=http) as streams:
                read, write = streams[0], streams[1]
                async with ClientSession(read, write) as session:
                    yield session
        return

    from mcp import StdioServerParameters
    from mcp.client.stdio import stdio_client

    env = dict(os.environ)
    env["AJA_USER_TOKEN"] = token or ""
    env["AJA_LANGUAGE"] = language or ""
    params = StdioServerParameters(command=platform.mcp_command, args=list(platform.mcp_args), env=env)
    async with stdio_client(params) as (read, write):
        async with ClientSession(read, write) as session:
            yield session


async def _list(session: Any, platform: Platform) -> dict[str, ToolInfo]:
    await session.initialize()
    listed = await session.list_tools()
    return {
        tool.name: _tool_info(tool, platform)
        for tool in listed.tools
        if tool.name not in platform.hidden_tools
    }


@asynccontextmanager
async def open_link(
    token: str | None, language: str | None = None, opened: list[Platform] | None = None
) -> AsyncIterator[McpLink]:
    """MCP sessions as this person, in their language, for one request: the platform's
    (`opened`)."""
    opened = [p for p in (opened or [platforms.home()]) if p.mcp_url or p.mcp_command]
    if not opened:
        yield McpLink()
        return

    if len(opened) == 1:
        # One platform: its tools under their own names, and its failure is the request's.
        async with _session(opened[0], token, language) as session:
            yield McpLink(session=session, tools=await _list(session, opened[0]))
        return

    async with AsyncExitStack() as stack:
        link = McpLink()
        for platform in opened:
            try:
                session = await stack.enter_async_context(_session(platform, token, language))
                tools = await _list(session, platform)
            except Exception as error:  # noqa: BLE001 — one platform down never takes the others with it
                logger.warning("MCP of %s is not available (%s): left out of this turn.", platform.id, type(error).__name__)
                continue
            link.sessions[platform.id] = session
            for info in tools.values():
                # The model (and the cards) know it by its exposed name; `remote` is what its server calls it.
                info.name = exposed_name(platform.id, info.remote)
                info.covers = tuple(exposed_name(platform.id, c) for c in info.covers)
                link.tools[info.name] = info
        yield link
