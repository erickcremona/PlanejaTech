ARG BASE
FROM ${BASE}
ARG BASE_DIGEST
ARG RECIPE_SHA256
ARG RUNTIME_LOCK_SHA256
LABEL org.planejatech.ui.recipe="planejatech-ui-node24.24-playwright1.65-official-runtime-v1" \
      org.planejatech.ui.base="${BASE_DIGEST}" \
      org.planejatech.ui.recipe-sha256="${RECIPE_SHA256}" \
      org.planejatech.ui.runtime-lock-sha256="${RUNTIME_LOCK_SHA256}"
WORKDIR /deps
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund && node node_modules/playwright/cli.js install-deps chromium && rm -rf /deps /root/.npm
