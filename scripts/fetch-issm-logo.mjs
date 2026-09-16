import { mkdirSync, writeFileSync } from "node:fs";

const res = await fetch("https://issm-admission.vercel.app/");
const html = await res.text();
const match = html.match(/data:image\/png;base64,([^"']+)/);
if (!match) {
  throw new Error("ISSM logo not found on reference site");
}
mkdirSync("public", { recursive: true });
writeFileSync("public/issm-logo.png", Buffer.from(match[1], "base64"));
console.log("wrote public/issm-logo.png");
