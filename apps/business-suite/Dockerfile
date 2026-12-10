# One image: the exported web app and the Node server together. Build from the repository root:
#   docker build -f apps/business-suite/Dockerfile -t business-suite .
FROM node:24-slim AS build
WORKDIR /repo
COPY . .
RUN npm ci --workspace business-suite --include-workspace-root=false || npm ci
ENV EXPO_PUBLIC_DATA=server
RUN npm run export:server -w business-suite

FROM node:24-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 STATIC_DIR=/app/web FILES_DIR=/data/files
WORKDIR /app
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/packages ./packages
COPY --from=build /repo/apps/business-suite/server ./apps/business-suite/server
COPY --from=build /repo/apps/business-suite/supabase ./apps/business-suite/supabase
COPY --from=build /repo/apps/business-suite/dist-server ./web
RUN groupadd -r app && useradd -r -g app app && mkdir -p /data/files && chown -R app:app /data
USER app
VOLUME /data/files
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8787/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--experimental-transform-types", "--disable-warning=ExperimentalWarning", "apps/business-suite/server/src/main.ts"]
