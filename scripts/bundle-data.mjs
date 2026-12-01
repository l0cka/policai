import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const ROOTS = [
	{ dir: "data", match: /\.(json|md)$/ },
	{ dir: "public/data", match: /\.json$/ },
];
const OUT = ".open-next/bundled-files.txt";

async function walk(dir) {
	const entries = await readdir(dir, { withFileTypes: true });
	const nested = await Promise.all(
		entries.map((entry) => {
			const full = path.join(dir, entry.name);
			return entry.isDirectory() ? walk(full) : [full];
		}),
	);
	return nested.flat();
}

const files = {};
for (const { dir, match } of ROOTS) {
	for (const file of (await walk(dir)).filter((name) => match.test(name)).sort()) {
		files[file.split(path.sep).join("/")] = await readFile(file, "utf8");
	}
}

await mkdir(path.dirname(OUT), { recursive: true });
await writeFile(OUT, JSON.stringify(files));
console.log(`bundle-data: ${Object.keys(files).length} files -> ${OUT}`);
