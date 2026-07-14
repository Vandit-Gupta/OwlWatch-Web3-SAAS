FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
# Build args for Vite env injection at build time
ARG VITE_CLERK_PUBLISHABLE_KEY
ARG VITE_API_BASE
ARG VITE_WS_URL
ARG VITE_TREASURY_ADDRESS
ARG VITE_SOLANA_NETWORK=devnet
RUN npm run build

FROM nginx:alpine AS production
COPY --from=builder /app/dist /usr/share/nginx/html
# SPA fallback — all routes serve index.html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:80/ || exit 1
CMD ["nginx", "-g", "daemon off;"]
