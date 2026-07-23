# Remote HTTP host (Streamable HTTP). Deploy on any container platform
# (Fly, Railway, Cloud Run, ...). For Cloudflare Workers use `wrangler deploy` instead.
FROM node:20-slim AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci
COPY tsconfig.json tsup.config.ts ./
COPY src ./src
COPY vendor ./vendor
RUN npm run build

FROM node:20-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
EXPOSE 3000
CMD ["node", "dist/http.js"]
