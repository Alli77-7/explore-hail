# أدوات أجا (MCP): تقرأ من الباك اند وتعطي أجا المعالم والخدمات. السياق: مجلد agent-aja/mcp
# الشغل: docker build -t explore-hail-mcp agent-aja/mcp
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /srv/mcp

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY explore_hail_mcp.py .

RUN useradd --system --uid 10003 --no-create-home mcp
USER mcp

# داخل الحاوية لازم يستقبل من الحاويات الثانية، فنفتح العنوان. الشبكة الداخلية فقط، ما ننشر المنفذ للعالم
ENV EH_MCP_HOST=0.0.0.0 EH_MCP_PORT=9000
EXPOSE 9000

CMD ["python", "explore_hail_mcp.py"]
