import fs from "node:fs";
// edit(file, [[old, new], ...]): each old must occur exactly once; keeps CRLF files CRLF
export function edit(file, pairs) {
  let text = fs.readFileSync(file, "utf8");
  const crlf = text.includes("\r\n");
  if (crlf) text = text.replace(/\r\n/g, "\n");
  for (const [a, b] of pairs) {
    const n = text.split(a).length - 1;
    if (n !== 1) throw new Error(`${file}: ${n} matches for ${a.slice(0, 60)}`);
    text = text.replace(a, () => b);
  }
  if (crlf) text = text.replace(/\n/g, "\r\n");
  fs.writeFileSync(file, text);
}
