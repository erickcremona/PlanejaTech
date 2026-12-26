ARG BASE
FROM ${BASE}
WORKDIR /prepared/frontend
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund && node -p "require('./node_modules/@playwright/test/package.json').version" && rm -rf /root/.npm
ARG BROWSER=0
ENV PLAYWRIGHT_BROWSERS_PATH=/prepared/browsers
RUN if [ "$BROWSER" = "1" ]; then node node_modules/playwright/cli.js install --with-deps chromium && chmod -R a+rX /prepared/browsers; else mkdir -p /prepared/browsers; fi
