import fs from "fs";
import path from "path";
import ts from "typescript";

const rootDir = process.cwd();
const allowlistPath = path.join(rootDir, "scripts", "strings-allowlist.json");
const allowlist = JSON.parse(fs.readFileSync(allowlistPath, "utf8"));
const allowlistedFiles = new Set(allowlist.allowlistedFiles || []);
const allowedLiterals = new Set(allowlist.allowedLiterals || []);

// Optional CLI target path (used by tests to prove check fails on a deliberate violation)
const targetArg = process.argv[2];

function collectTsxFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsxFiles(full));
    } else if (entry.isFile() && full.endsWith(".tsx")) {
      results.push(full);
    }
  }
  return results;
}

const files = targetArg
  ? [path.resolve(rootDir, targetArg)]
  : collectTsxFiles(path.join(rootDir, "src", "components"));

const violations = [];

for (const file of files) {
  const rel = path.relative(rootDir, file).replace(/\\/g, "/");
  if (!targetArg && allowlistedFiles.has(rel)) {
    continue;
  }
  const sourceText = fs.readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

  function visit(node) {
    if (ts.isJsxText(node)) {
      const text = node.getText(sf).trim();
      if (text.length > 0 && /[a-zA-Z]/.test(text) && !allowedLiterals.has(text)) {
        const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
        violations.push({ file: rel, line: line + 1, col: character + 1, text });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
}

if (violations.length > 0) {
  console.error("Hard-coded JSX string literals found outside content registry t(\"key\"):");
  for (const v of violations) {
    console.error(`  ${v.file}:${v.line}:${v.col} -> "${v.text}"`);
  }
  process.exit(1);
}

console.log(`check:strings OK (${files.length} file(s) scanned, ${allowlistedFiles.size} legacy file(s) allowlisted)`);
