# Build stage: compile the TypeScript into dist/.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

# Run stage: the official Playwright image already has Chromium and its system
# libraries. Keep its tag in step with the playwright version in package-lock.json.
FROM mcr.microsoft.com/playwright:v1.65.1-noble
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY --from=build --chown=pwuser:pwuser /app/node_modules ./node_modules
COPY --from=build --chown=pwuser:pwuser /app/dist ./dist
COPY --from=build --chown=pwuser:pwuser /app/package.json ./
USER pwuser
EXPOSE 3000
CMD ["node", "dist/bin-chicken-api.js"]
