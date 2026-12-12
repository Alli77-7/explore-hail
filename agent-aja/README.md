# Aja (أجا)

The AI assistant of Explore Hail, named after Mount Aja in Hail.

- `agent/` — the server (Python, FastAPI). It reads the person's message, calls the platform's MCP tools and
  answers; anything that changes data becomes a card the person must approve first.
  Copy `agent/.env.example` to `agent/.env`, then from `agent/`:
  `pip install -r requirements.txt`, `python -m uvicorn app.main:app --port 8100`,
  tests: `python -m unittest discover -s tests -t .`
- `screen/` — the chat panel and the character (React), mounted once in the page: `<Aja platform="…" agentUrl="…" />`.
- `mcp/` — Aja's tools (an MCP server, read-only): `explore_hail_mcp.py` reads attractions and services from the
  backend API (`EH_API_URL`, default `http://127.0.0.1:3000`) and serves `http://127.0.0.1:9000/mcp`;
  set `MCP_URL=http://127.0.0.1:9000/mcp` in `agent/.env`. Run it with the agent's venv: `agent/.venv/Scripts/python mcp/explore_hail_mcp.py`.
- `demo/` — a stand-in page to try the screen (`npm install`, `npm run dev`).

Known gaps: chats are kept in memory only; the tools only read (no bookings yet); the character drawings in `screen/aja-mascot*.svg` are placeholders.
