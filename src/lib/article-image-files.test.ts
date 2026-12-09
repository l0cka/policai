/* @vitest-environment node */

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp, { type Metadata } from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ARTICLE_IMAGE_ROOT } from "@/lib/articles";
import { orientedSize, readArticleImageFiles } from "./article-image-files";

const meta = (partial: Partial<Metadata>): Metadata => partial as Metadata;

describe("orientedSize", () => {
	it("keeps landscape dimensions for orientation 1", () => {
		expect(orientedSize(meta({ width: 2048, height: 1365, orientation: 1 }))).toEqual({
			width: 2048,
			height: 1365,
		});
	});

	it("treats a missing orientation as 1", () => {
		expect(orientedSize(meta({ width: 800, height: 600 }))).toEqual({
			width: 800,
			height: 600,
		});
	});

	it("swaps dimensions for orientation 4", () => {
		expect(orientedSize(meta({ width: 800, height: 600, orientation: 4 }))).toEqual({
			width: 800,
			height: 600,
		});
	});

	it("swaps dimensions at the orientation-5 boundary", () => {
		expect(orientedSize(meta({ width: 800, height: 600, orientation: 5 }))).toEqual({
			width: 600,
			height: 800,
		});
	});

	it("swaps dimensions for rotated orientations 6 and 8", () => {
		expect(orientedSize(meta({ width: 2048, height: 1365, orientation: 6 }))).toEqual({
			width: 1365,
			height: 2048,
		});
		expect(orientedSize(meta({ width: 2048, height: 1365, orientation: 8 }))).toEqual({
			width: 1365,
			height: 2048,
		});
	});

	it("returns undefined when width or height is missing", () => {
		expect(orientedSize(meta({ width: 0, height: 600 }))).toBeUndefined();
		expect(orientedSize(meta({ width: 800, height: 0 }))).toBeUndefined();
		expect(orientedSize(meta({ height: 600 }))).toBeUndefined();
	});
});

describe("readArticleImageFiles", () => {
	let publicDir: string;

	beforeAll(async () => {
		publicDir = await mkdtemp(path.join(os.tmpdir(), "article-image-files-"));
	});

	afterAll(async () => {
		await rm(publicDir, { recursive: true, force: true });
	});

	async function put(relative: string, data: Buffer | string) {
		const target = path.join(publicDir, ARTICLE_IMAGE_ROOT, relative);
		await mkdir(path.dirname(target), { recursive: true });
		await writeFile(target, data);
		return target;
	}

	it("returns an empty map when the image root does not exist", async () => {
		const empty = await mkdtemp(path.join(os.tmpdir(), "article-image-empty-"));
		try {
			expect(await readArticleImageFiles(empty)).toEqual(new Map());
		} finally {
			await rm(empty, { recursive: true, force: true });
		}
	});

	it("keys nested files by slash-separated root-relative path and records bytes", async () => {
		const body = Buffer.from("not an image, but a file");
		await put("essay-one/lead.txt", body);
		const files = await readArticleImageFiles(publicDir);
		expect([...files.keys()]).toContain(`${ARTICLE_IMAGE_ROOT}/essay-one/lead.txt`);
		expect(files.get(`${ARTICLE_IMAGE_ROOT}/essay-one/lead.txt`)).toEqual({
			bytes: body.length,
		});
		await rm(path.join(publicDir, "images"), { recursive: true, force: true });
	});

	it("excludes dotfiles and dot-directories", async () => {
		await put("essay-two/.hidden.txt", "hidden");
		await put("essay-two/.git/config", "gitdir");
		await put("essay-two/visible.txt", "visible");
		const files = await readArticleImageFiles(publicDir);
		const keys = [...files.keys()].filter((key) => key.startsWith(`${ARTICLE_IMAGE_ROOT}/essay-two/`));
		expect(keys).toEqual([`${ARTICLE_IMAGE_ROOT}/essay-two/visible.txt`]);
		await rm(path.join(publicDir, "images"), { recursive: true, force: true });
	});

	it("orders entries by key so the map is deterministic", async () => {
		await put("essay-three/zeta.txt", "z");
		await put("essay-three/alpha.txt", "a");
		await put("essay-three/mid.txt", "m");
		const files = await readArticleImageFiles(publicDir);
		const keys = [...files.keys()].filter((key) => key.startsWith(`${ARTICLE_IMAGE_ROOT}/essay-three/`));
		expect(keys).toEqual([
			`${ARTICLE_IMAGE_ROOT}/essay-three/alpha.txt`,
			`${ARTICLE_IMAGE_ROOT}/essay-three/mid.txt`,
			`${ARTICLE_IMAGE_ROOT}/essay-three/zeta.txt`,
		]);
		await rm(path.join(publicDir, "images"), { recursive: true, force: true });
	});

	it("reads format and dimensions from a real image file", async () => {
		const jpeg = await sharp({ create: { width: 640, height: 480, channels: 3, background: "#123" } })
			.jpeg({ quality: 80 })
			.toBuffer();
		const target = await put("essay-four/lead.jpg", jpeg);
		const files = await readArticleImageFiles(publicDir);
		const entry = files.get(`${ARTICLE_IMAGE_ROOT}/essay-four/lead.jpg`);
		expect(entry).toMatchObject({ format: "jpeg", width: 640, height: 480 });
		expect(entry?.bytes).toBe(jpeg.length);
		await rm(target, { force: true });
		await rm(path.join(publicDir, "images"), { recursive: true, force: true });
	});
});