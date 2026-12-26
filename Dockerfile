FROM node:22-alpine
WORKDIR /app
RUN mkdir /app/data && chown node:node /app/data
COPY package.json server.js rooms.js engine.js maps.js index.html script.js style.css board.js audio.js mapshapes.js ./
COPY assets/ assets/
USER node
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
CMD ["node", "server.js"]
