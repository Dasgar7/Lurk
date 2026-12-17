# ==============================================================================
# LURK PRODUCTION DOCKERFILE
# Node 24 + Playwright Headless Chromium + Non-root Execution
# ==============================================================================

FROM node:24-bookworm-slim AS base

ENV NODE_ENV=production
ENV PORT=3000
# Install Playwright browsers in a shared path the non-root node user can read.
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

# Install system dependencies required for headless Chromium / Playwright
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    wget \
    gnupg \
    procps \
    libnss3 \
    libnspr4 \
    libatk1.0-0 \
    libatk-bridge2.0-0 \
    libcups2 \
    libdrm2 \
    libdbus-1-3 \
    libxcomposite1 \
    libxdamage1 \
    libxext6 \
    libxfixes3 \
    libxrandr2 \
    libgbm1 \
    libpango-1.0-0 \
    libcairo2 \
    libasound2 \
    fonts-liberation \
    fonts-dejavu-core \
    fontconfig \
    libxshmfence1 \
    && rm -rf /var/lib/apt/lists/*

# Make sure fontconfig resolves fonts for headless Chromium screenshots
RUN fc-cache -f

WORKDIR /app

# Install dependencies (including devDependencies needed for build)
COPY package.json package-lock.json* ./
RUN npm install --include=dev --no-audit --no-fund

# Install Playwright browser binaries and their system libs for the non-root runtime user
RUN npx playwright install --with-deps chromium && chmod -R a+rX /ms-playwright

# Copy application source code
COPY . .

# Build Vite frontend and compiled server
RUN npm run build

# Prune devDependencies to keep image lean
RUN npm prune --omit=dev

# Setup runtime directories with appropriate permissions for non-root node user
RUN mkdir -p data .lurk_workspaces .lurk_data && chown -R node:node /app

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -f http://localhost:3000/api/health || exit 1

CMD ["npm", "run", "start"]
