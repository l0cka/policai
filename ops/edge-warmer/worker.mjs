// Keeps policai.org's pages in Cloudflare's Sydney cache. A quiet page drops
// out of a location's cache, and the first reader there then waits about
// 230 ms for it instead of about 10 ms (docs/hosting-argus.md).
const SITEMAP = "https://policai.org/sitemap.xml";
const HEADERS = { "user-agent": "policai-edge-warmer" };
// A Worker may hold six connections open at once.
const CONCURRENCY = 6;

async function load(url) {
	const response = await fetch(url, { headers: HEADERS });
	// Read to the end so Cloudflare stores the whole page.
	await response.arrayBuffer();
	return response;
}

export async function warm() {
	const sitemap = await fetch(SITEMAP, { headers: HEADERS });
	if (!sitemap.ok) throw new Error(`edge warmer: sitemap answered ${sitemap.status}`);
	const urls = [...(await sitemap.text()).matchAll(/<loc>(https:\/\/policai\.org[^<]*)<\/loc>/g)].map((match) => match[1]);
	if (urls.length === 0) throw new Error("edge warmer: sitemap lists no pages");

	const summary = { pages: urls.length, hit: 0, miss: 0, other: 0, locations: [], failed: [] };
	const locations = new Set();
	const queue = [...urls];
	await Promise.all(
		Array.from({ length: CONCURRENCY }, async () => {
			for (let url = queue.shift(); url; url = queue.shift()) {
				try {
					const response = await load(url);
					if (!response.ok) throw new Error(`status ${response.status}`);
					const cache = response.headers.get("cf-cache-status")?.toLowerCase();
					summary[cache === "hit" || cache === "miss" ? cache : "other"]++;
					locations.add(response.headers.get("cf-ray")?.split("-")[1] ?? "unknown");
				} catch (error) {
					summary.failed.push(`${url}: ${error.message}`);
				}
			}
		}),
	);
	summary.locations = [...locations].sort();
	return summary;
}

const worker = {
	// Placement moves only fetch() to Sydney, never scheduled(), so the cron
	// calls this same Worker through its SELF binding.
	async scheduled(controller, env) {
		const response = await env.SELF.fetch("https://edge-warmer/", { method: "POST" });
		if (!response.ok) throw new Error(`edge warmer: run answered ${response.status}`);
	},

	// Reachable only through SELF: the Worker has no route or workers.dev URL.
	async fetch() {
		const summary = await warm();
		console.log(JSON.stringify(summary));
		return Response.json(summary, { status: summary.failed.length > 0 ? 500 : 200 });
	},
};

export default worker;
