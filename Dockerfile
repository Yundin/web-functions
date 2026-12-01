# multi-stage build (node:25-slim: no native modules in this service)
FROM node:25-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY . .
# fail the image build on type errors
RUN npx tsc --noEmit

FROM node:25-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY src ./src
# config.yaml is volume-mounted by the stack compose (CONFIG_PATH)
CMD ["./node_modules/.bin/tsx", "src/index.ts"]
