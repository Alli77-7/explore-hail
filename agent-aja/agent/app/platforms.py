"""
The platform this agent serves, with its MCP server: Explore Hail.

The MCP server (the tools Aja can use) is in MCP_URL (HTTP), or in MCP_COMMAND and MCP_ARGS (stdio).
With neither, Aja has no tools and can only chat.
"""

import re
from dataclasses import dataclass, field

from app import config

ID = re.compile(r"^[a-z0-9][a-z0-9-]{0,49}$")


@dataclass(frozen=True)
class Platform:
    id: str
    name: str
    about: str = ""
    # Its MCP server: an HTTP url, or a command (stdio). Neither: no tools.
    mcp_url: str = ""
    mcp_command: str = ""
    mcp_args: tuple[str, ...] = ()
    identity_header: str = "Authorization"
    agent_key_header: str = ""
    agent_key: str = field(default="", repr=False)
    read_only_tools: frozenset[str] = frozenset()
    confirm_tools: frozenset[str] = frozenset()
    hidden_tools: frozenset[str] = frozenset()
    # Its read-only tool for the morning summary. Empty: no summary.
    briefing_tool: str = ""


def home() -> Platform:
    """The platform, from the .env settings."""
    return Platform(
        id=config.PLATFORM_ID,
        name=config.PLATFORM_NAME,
        about=config.PLATFORM_ABOUT,
        mcp_url=config.MCP_URL,
        mcp_command=config.MCP_COMMAND,
        mcp_args=tuple(config.MCP_ARGS),
        identity_header=config.MCP_IDENTITY_HEADER,
        agent_key_header=config.MCP_AGENT_KEY_HEADER,
        agent_key=config.AGENT_SHARED_SECRET,
        read_only_tools=frozenset(config.READ_ONLY_TOOLS),
        confirm_tools=frozenset(config.CONFIRM_TOOLS),
        hidden_tools=frozenset(config.HIDDEN_TOOLS),
        briefing_tool=config.BRIEFING_TOOL,
    )


def get(platform_id: str | None) -> Platform | None:
    platform = home()
    return platform if platform_id == platform.id else None


def current() -> Platform:
    return home()


def opened_for(platform: Platform) -> list[Platform]:
    """Whose tools the person has: the platform's own."""
    return [platform]


def name_of(platform_id: str | None) -> str:
    platform = get(platform_id)
    return platform.name if platform else (platform_id or "")
