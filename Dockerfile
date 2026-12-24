FROM node:24-alpine AS builder
WORKDIR /app

# Install dependencies. No package needs an install script, so none may run.
COPY custom-generator-codelab/package*.json ./custom-generator-codelab/
RUN cd custom-generator-codelab && npm ci --ignore-scripts

# Copy source and build. The Online-IDE is deployed separately.
COPY . .
ARG SKIP_ONLINE_IDE_BUILD=1
ARG CORS_PROXY_URL=
ENV SKIP_ONLINE_IDE_BUILD=$SKIP_ONLINE_IDE_BUILD
ENV CORS_PROXY_URL=$CORS_PROXY_URL
ENV NODE_OPTIONS=--max_old_space_size=2048
RUN npm run build

# --- Production stage: static files plus the file server only ---
FROM node:24-alpine AS production
WORKDIR /app
ENV NODE_ENV=production

COPY custom-generator-codelab/package*.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=builder /app/custom-generator-codelab/dist ./build

EXPOSE 8080
USER node

CMD ["npm","start"]
