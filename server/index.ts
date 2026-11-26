import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createApp } from "./app.js";
import { TaskDatabase } from "./database.js";

mkdirSync("data", { recursive: true });
const database = new TaskDatabase(join("data", "tasks.sqlite"));
const port = 3001;
const server = createApp(database);

server.listen(port, "127.0.0.1", () => {
  console.log(`API listening at http://127.0.0.1:${port}`);
});

function shutdown() {
  server.close(() => {
    database.close();
    process.exit(0);
  });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
