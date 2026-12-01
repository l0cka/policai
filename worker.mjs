import bundledFilesText from "./.open-next/bundled-files.txt";
import openNext from "./.open-next/worker.js";
import { withOriginalImageFallback } from "./src/lib/image-fallback.mjs";

globalThis[Symbol.for("policai.bundledFiles")] = bundledFilesText;

const worker = {
	fetch(request, env, ctx) {
		const url = new URL(request.url);
		if (url.pathname.startsWith("/_rsc/")) {
			url.pathname = url.pathname.slice("/_rsc".length);
			request = new Request(url, request);
		}
		if (url.pathname.startsWith("/_bundled/")) {
			return new Response("Not found", { status: 404 });
		}
		if (url.pathname === "/_next/image") {
			return withOriginalImageFallback(() => openNext.fetch(request, env, ctx), request, env);
		}
		return openNext.fetch(request, env, ctx);
	},

	async scheduled(controller, env) {
		const hour = new Intl.DateTimeFormat("en-AU", {
			timeZone: "Australia/Sydney",
			hour: "numeric",
			hourCycle: "h23",
		}).format(controller.scheduledTime);
		if (Number(hour) !== 0) return;
		if (!env.DEPLOY_HOOK_URL) throw new Error("nightly rebuild: no DEPLOY_HOOK_URL secret");
		const response = await fetch(env.DEPLOY_HOOK_URL, { method: "POST" });
		if (!response.ok) throw new Error(`nightly rebuild: deploy hook answered ${response.status}`);
	},
};

export default worker;
