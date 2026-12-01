import path from "node:path";

const BUNDLED_FILES_KEY = Symbol.for("policai.bundledFiles");

type Files = Readonly<Record<string, string>>;
type GlobalWithBundle = typeof globalThis & { [BUNDLED_FILES_KEY]?: string };

let parsedRaw: string | undefined;
let parsedFiles: Files | undefined;

function isOnWorkers(): boolean {
	return (
		typeof navigator !== "undefined" &&
		navigator.userAgent === "Cloudflare-Workers"
	);
}

function bundle(): Files {
	const raw = (globalThis as GlobalWithBundle)[BUNDLED_FILES_KEY];
	if (typeof raw !== "string") {
		throw new Error("bundled data: no Text bundle registered");
	}
	if (parsedFiles && parsedRaw === raw) {
		return parsedFiles;
	}
	parsedFiles = JSON.parse(raw) as Files;
	parsedRaw = raw;
	return parsedFiles;
}

function repoRelative(filePath: string): string {
	return path.relative(process.cwd(), path.resolve(filePath)).split(path.sep).join("/");
}

export async function readBundledFile(
	filePath: string,
): Promise<string | null | undefined> {
	if (!isOnWorkers()) return undefined;
	return bundle()[repoRelative(filePath)] ?? null;
}

export async function listBundledDir(
	dir: string,
): Promise<string[] | undefined> {
	if (!isOnWorkers()) return undefined;
	const prefix = `${repoRelative(dir)}/`;
	return Object.keys(bundle())
		.filter((key) => key.startsWith(prefix) && !key.slice(prefix.length).includes("/"))
		.map((key) => key.slice(prefix.length));
}
