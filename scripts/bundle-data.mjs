import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { projectForWorker } from "./bundle-projection.mjs";

const ROOTS = [
	{ dir: "data", match: /\.(json|md)$/, exclude: /^data\/chunks\// },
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
for (const { dir, match, exclude } of ROOTS) {
	for (const file of (await walk(dir)).filter((name) => match.test(name)).sort()) {
		const normalized = file.split(path.sep).join("/");
		if (exclude && exclude.test(normalized)) continue;
		const text = projectForWorker(normalized, await readFile(file, "utf8"));
		if (text !== null) files[normalized] = text;
	}
}

await mkdir(path.dirname(OUT), { recursive: true });
await writeFile(OUT, JSON.stringify(files));
console.log(`bundle-data: ${Object.keys(files).length} files -> ${OUT}`);
