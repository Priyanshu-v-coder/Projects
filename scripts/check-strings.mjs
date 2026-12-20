import fs from "fs";
import path from "path";
import ts from "typescript";

const rootDir = process.cwd();
const allowlistPath = path.join(rootDir, "scripts", "strings-allowlist.json");
const allowlist = JSON.parse(fs.readFileSync(allowlistPath, "utf8"));
const allowlistedFiles = new Set(allowlist.allowlistedFiles || []);
const allowedLiterals = new Set(allowlist.allowedLiterals || []);

const CHECKED_ATTRS = new Set(["aria-label", "placeholder", "title", "alt"]);
const TOAST_CALLEES = new Set([
  "setError",
  "setMsg",
  "setActionMsg",
  "setFeedback",
  "toast",
]);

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

function checkText(sf, rel, node, text, kind) {
  const trimmed = text.trim();
  if (trimmed.length > 0 && /[a-zA-Z]/.test(trimmed) && !allowedLiterals.has(trimmed)) {
    const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    violations.push({ file: rel, line: line + 1, col: character + 1, kind, text: trimmed });
  }
}

for (const file of files) {
  const rel = path.relative(rootDir, file).replace(/\\/g, "/");
  if (!targetArg && allowlistedFiles.has(rel)) {
    continue;
  }
  const sourceText = fs.readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

  function visit(node) {
    // 1. JSX text nodes
    if (ts.isJsxText(node)) {
      checkText(sf, rel, node, node.getText(sf), "jsx-text");
    }

    // 2. JSX attributes: aria-label, placeholder, title, alt
    if (ts.isJsxAttribute(node)) {
      const attrName = node.name.getText(sf);
      if (CHECKED_ATTRS.has(attrName) && node.initializer) {
        if (ts.isStringLiteral(node.initializer)) {
          checkText(sf, rel, node.initializer, node.initializer.text, `attr:${attrName}`);
        } else if (
          ts.isJsxExpression(node.initializer) &&
          node.initializer.expression &&
          ts.isStringLiteral(node.initializer.expression)
        ) {
          checkText(
            sf,
            rel,
            node.initializer.expression,
            node.initializer.expression.text,
            `attr:${attrName}`
          );
        }
      }
    }

    // 3. Toast / error setter string literal calls
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const callee = node.expression.text;
      if (TOAST_CALLEES.has(callee)) {
        for (const arg of node.arguments) {
          if (ts.isStringLiteral(arg)) {
            checkText(sf, rel, arg, arg.text, `call:${callee}`);
          }
        }
      }
    }

    ts.forEachChild(node, visit);
  }
  visit(sf);
}

if (violations.length > 0) {
  console.error("Hard-coded string literals found outside content registry t(\"key\"):");
  for (const v of violations) {
    console.error(`  ${v.file}:${v.line}:${v.col} [${v.kind}] -> "${v.text}"`);
  }
  process.exit(1);
}

console.log(
  `check:strings OK (${files.length} file(s) scanned, ${allowlistedFiles.size} legacy file(s) allowlisted)`
);
