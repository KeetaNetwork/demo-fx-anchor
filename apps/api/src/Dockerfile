# The base image has no default: the cloud component passes its required nodeImage option as NODE_IMAGE
ARG NODE_IMAGE
FROM ${NODE_IMAGE} AS base

# 
# Build stage
# 
FROM base AS builder

RUN apk add --no-cache gcompat || :
WORKDIR /app

ARG SOURCE_DIR=.

COPY ${SOURCE_DIR} .

RUN npm ci --omit=dev

#
# Runner stage
#
FROM base AS runner
WORKDIR /app

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 demo-fx-anchor

COPY --from=builder --chown=demo-fx-anchor:nodejs /app/ /app/

USER demo-fx-anchor
EXPOSE 8080

ENV PORT 8080
ENV NODE_ENV production

CMD ["node", "main.cjs"]
