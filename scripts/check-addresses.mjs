import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { foreignAddresses } from "./addresses.mjs";

const dir = fileURLToPath(new URL("../apps/web/dist", import.meta.url));
if (!existsSync(dir)) {
  console.error("Nothing was built: apps/web/dist is missing.");
  process.exit(1);
}
const found = foreignAddresses(dir);
if (found.length > 0) {
  console.error("Built files name an address that is not approved:");
  for (const { file, address } of found) console.error(`  ${file}: ${address}`);
  process.exit(1);
}
console.log("built files name no unapproved address");
