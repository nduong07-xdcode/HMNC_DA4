import { writeFileSync } from "node:fs";

const endpoint = new URL(process.env.MOVIEMATCH_API_URL);
if (endpoint.protocol !== "https:") {
  throw new Error("MOVIEMATCH_API_URL must be the public HTTPS URL of the backend");
}
const config = [
  `window.MOVIEMATCH_API_URL = ${JSON.stringify(endpoint.origin)};`,
  "window.MOVIEMATCH_API_TIMEOUT_MS = 90000;",
  "",
].join("\n");
writeFileSync(new URL("./public/config.js", import.meta.url), config);
