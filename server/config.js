import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

// Load backend settings relative to this file so scripts work from the repo root
// as well as when launched directly from the server directory.
dotenv.config({ path: fileURLToPath(new URL("./.env", import.meta.url)), quiet: true });
