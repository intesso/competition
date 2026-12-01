# The portal as one image: the API and the built pages. It needs a PostgreSQL database next to it, see
# docker-compose.yml in this folder. Built from the root of the repository (the folder shared is part of it):
#   docker build -f portal/Dockerfile -t competition-portal .

FROM node:26-slim AS build
WORKDIR /app/portal
COPY portal/package.json portal/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY shared/ /app/shared/
COPY portal/ ./
RUN npm run build

FROM node:26-slim
ENV TZ=Europe/Zurich NODE_ENV=production
WORKDIR /app/portal
COPY portal/package.json portal/package-lock.json ./
# only what the server needs: the pages are built already
RUN npm ci --omit=dev --no-audit --no-fund
COPY shared/ /app/shared/
COPY portal/server ./server
COPY --from=build /app/portal/web/dist ./web/dist
# the music files; the program does not run as root
RUN mkdir -p /data && chown node:node /data
ENV PORT=8090 FILES_DIR=/data
VOLUME /data
EXPOSE 8090
USER node
CMD ["node", "server/main.ts"]
