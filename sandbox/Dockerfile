FROM public.ecr.aws/docker/library/node:22-bookworm-slim AS agent
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/sandbox/agent
COPY agent/package.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force

FROM public.ecr.aws/docker/library/node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-pip python3-venv python3-pytest git ripgrep curl ca-certificates less procps chromium fonts-liberation fonts-noto-color-emoji \
 && rm -rf /var/lib/apt/lists/*

RUN npm install -g @anthropic-ai/claude-code@2 && npm cache clean --force
RUN PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm install -g @playwright/mcp@0.0.87 && npm cache clean --force
RUN pip3 install --no-cache-dir --break-system-packages uv
RUN git config --system --add safe.directory "*" \
 && git config --system user.name "Candidate" \
 && git config --system user.email "candidate@sandbox.invalid" \
 && git config --system init.defaultBranch main

RUN userdel -r node \
 && groupadd -g 1000 candidate \
 && useradd -m -u 1000 -g 1000 -s /bin/bash candidate \
 && mkdir -p /workspace /agents \
 && chown candidate:candidate /workspace /agents

COPY --from=agent /opt/sandbox/agent/node_modules /opt/sandbox/agent/node_modules
COPY agent/*.mjs agent/package.json /opt/sandbox/agent/
COPY browser.mjs /opt/sandbox/browser.mjs
COPY profile.sh /etc/profile.d/sandbox.sh

ENV DISABLE_AUTOUPDATER=1 \
    DISABLE_TELEMETRY=1 \
    DISABLE_ERROR_REPORTING=1 \
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    PYTHONDONTWRITEBYTECODE=1 \
    UV_PYTHON_DOWNLOADS=never \
    MCP_TIMEOUT=90000 \
    HOME=/home/candidate \
    AGENT_PORT=7681 \
    AGENT_ROOT=/workspace \
    AGENT_WORKTREES=/agents

USER candidate
WORKDIR /workspace
EXPOSE 7681
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s CMD curl -fs -o /dev/null -w '%{http_code}' http://127.0.0.1:7681/health | grep -q 401
CMD ["node", "/opt/sandbox/agent/server.mjs"]
