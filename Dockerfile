FROM node:24-alpine
WORKDIR /app
COPY server.mjs ./
COPY public ./public
COPY data ./data
ENV NODE_ENV=production PORT=8030 DATA_DIR=/state NODE_OPTIONS=--max-old-space-size=48
VOLUME /state
EXPOSE 8030
USER node
CMD ["node", "server.mjs"]
