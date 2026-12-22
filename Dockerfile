FROM node:24-slim AS deps
WORKDIR /app
COPY package.json yarn.lock ./
RUN yarn install --frozen-lockfile && yarn cache clean

FROM node:24-slim AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN yarn build

FROM node:24-slim AS prod-deps
WORKDIR /app
COPY package.json yarn.lock ./
RUN yarn install --production --frozen-lockfile && yarn cache clean

FROM node:24-slim AS prod
WORKDIR /app
ENV NODE_ENV=production
RUN groupadd --system sixcode && useradd --system --gid sixcode sixcode \
    && mkdir -p /app/logs && chown sixcode:sixcode /app/logs
COPY --from=prod-deps --chown=sixcode:sixcode /app/node_modules ./node_modules
COPY --from=build --chown=sixcode:sixcode /app/dist ./dist
COPY --chown=sixcode:sixcode package.json ./
USER sixcode
EXPOSE 3000
CMD ["node", "dist/main.js"]
