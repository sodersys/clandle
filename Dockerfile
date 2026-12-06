FROM node:24-alpine
WORKDIR /app
COPY server.mjs ./
COPY public ./public
COPY data ./data
ENV NODE_ENV=production PORT=3000 DATA_DIR=/state
VOLUME /state
EXPOSE 3000
USER node
CMD ["node", "server.mjs"]
