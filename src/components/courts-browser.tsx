"use client";

import { useSyncExternalStore, useMemo, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { CourtRequirementsList } from "./court-requirements-list";
import {
	ExternalLink,
	ChevronDown,
	ChevronRight,
} from "lucide-react";
import {
	JURISDICTION_NAMES,
	getJurisdictionName,
	getPolicyDateTypeName,
	getPolicyTypeName,
	getPrimaryPolicyDate,
	type Policy,
	type Jurisdiction,
	type ShownCourtRequirement,
	type CourtRequirementActor,
} from "@/types";
import { auDate } from "@/lib/au-date";
import { formatPolicyDate } from "@/lib/format-policy-date";
import { AUDIT_CTA_ENABLED, AUDIT_URL } from "@/lib/site-nav";
import { jurisdictionAccent } from "@/lib/jurisdiction-accent";
import { cn } from "@/lib/utils";
import type { CourtAnalysisLink } from "@/lib/court-cross-links";
import type { RelatedInstrument } from "@/lib/related-policies";
import { isInEffectActive, StatusPill, SourceState } from "@/components/policy-indicators";
import { MetricStrip, PageIntro } from "@/components/layout";
import { NoResultsState } from "@/components/ui/empty-state";
import { FilterBar, FilterSearch, FilterSelect } from "@/components/filter-bar";

/** Group practice notes by jurisdiction, ordered with federal first. */
const JURISDICTION_ORDER: Jurisdiction[] = [
	"federal",
	"nsw",
	"vic",
	"qld",
	"wa",
	"sa",
	"tas",
	"act",
	"nt",
];

/** A practice note as the courts page sends it: full text, no source evidence. */
export type CourtPolicy = Omit<Policy, "verification"> & {
	verification: Pick<Policy["verification"], "status" | "checkedAt">;
};

interface CourtNote extends CourtPolicy {
	courtName: string;
}

type AudienceFilter = "all" | "judicial" | "self-represented" | "profession";
type SortMode = "jurisdiction" | "newest";


const AUDIENCE_TAGS: Record<Exclude<AudienceFilter, "all">, string[]> = {
	judicial: ["judicial officers", "judicial guidelines", "judiciary"],
	"self-represented": [
		"self-represented litigants",
		"litigants in person",
		"access to justice",
	],
	profession: ["legal profession"],
};

function extractCourtName(policy: CourtPolicy): string {
	return policy.agencies[0] || "Unknown Court";
}

function matchesAudience(note: CourtNote, audience: AudienceFilter, requirements: CourtRequirementActor[] = []): boolean {
	if (audience === "all") return true;
	const tags = note.tags.map((tag) => tag.toLowerCase());
	if (AUDIENCE_TAGS[audience].some((tag) => tags.includes(tag))) return true;
	// Use the published actor field, not incidental mentions in quotations.
	// Mixed audiences remain eligible for each applicable audience.
	const actorPatterns = {
		profession: /\b(?:legal practitioners?|practitioners?|lawyers?|legal representatives?|professional representatives?)\b/i,
		judicial: /\b(?:judicial officers?|judges?|judiciary)\b/i,
		"self-represented": /\b(?:self[- ]represented|unrepresented|litigants in person|non[- ]lawyers)\b/i,
	};
	return requirements.some(({ actor }) => actorPatterns[audience].test(actor.replace(/\bnon[- ]lawyers?\b/gi, audience === "profession" ? "" : "$&")));
}

function instrumentLabel(note: CourtNote): string {
	const tags = note.tags.map((tag) => tag.toLowerCase());
	if (tags.includes("procedural direction")) return "Procedural direction";
	if (tags.includes("practice direction")) return "Practice direction";
	if (
		tags.includes("judicial officers") ||
		tags.includes("judicial guidelines") ||
		tags.includes("judiciary")
	) return "Judicial guidance";
	if (tags.includes("guidance note")) return "Guidance note";
	if (tags.includes("guidelines")) return "Guidelines";
	return "Practice note";
}

function newestFirst(a: CourtNote, b: CourtNote): number {
	return (
		new Date(getPrimaryPolicyDate(b).date).getTime() -
		new Date(getPrimaryPolicyDate(a).date).getTime()
	);
}

function subscribeToCourtUrl(onChange: () => void) {
	window.addEventListener("popstate", onChange);
	window.addEventListener("courts-state", onChange);
	return () => {
		window.removeEventListener("popstate", onChange);
		window.removeEventListener("courts-state", onChange);
	};
}
const courtUrlSnapshot = () => window.location.search;
const serverCourtUrlSnapshot = () => "";

/** Prerendered by `app/courts/requirements.json/route.ts`; fetched once, on first need. */
export const COURT_REQUIREMENT_DETAILS_URL = "/courts/requirements.json";
type DetailsStatus = "idle" | "loading" | "ready" | "error";

function updateCourtUrl(values: Record<string, string | null>) {
	const url = new URL(window.location.href);
	for (const [key, value] of Object.entries(values)) {
		const isDefault = ((key === "jurisdiction" || key === "audience") && value === "all") || (key === "sort" && value === "jurisdiction");
		if (value && !isDefault) url.searchParams.set(key, value);
		else url.searchParams.delete(key);
	}
	// Replace this research state without a history entry per keystroke.
	// Preserve Next's history metadata so Back retains its scroll restoration.
	window.history.replaceState(window.history.state, "", url);
	window.dispatchEvent(new Event("courts-state"));
}

export function CourtsBrowser({
	policies,
	requirements = [],
	analysesByPolicy = {},
	relatedByPolicy = {},
	analysis = null,
}: {
	policies: CourtPolicy[];
	/** Who each verified requirement binds; the text loads when a note opens or a search starts. */
	requirements?: CourtRequirementActor[];
	analysesByPolicy?: Record<string, CourtAnalysisLink[]>;
	relatedByPolicy?: Record<string, RelatedInstrument[]>;
	analysis?: ReactNode;
}) {
	const queryString = useSyncExternalStore(subscribeToCourtUrl, courtUrlSnapshot, serverCourtUrlSnapshot);
	const restoredScroll = useRef(false);
	const containerRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (restoredScroll.current || queryString !== window.location.search) return;
		const top = window.history.state?.courtsScroll;
		if (typeof top !== "number" || !Number.isFinite(top)) {
			restoredScroll.current = true;
			return;
		}
		const container = containerRef.current;
		if (!container) return;
		// App Router can mount this tree while its Activity is still hidden.
		// Wait for a real layout, rather than scrolling a viewport-height page.
		const restore = () => {
			if (!container.getClientRects().length || restoredScroll.current || document.documentElement.scrollHeight < window.innerHeight + top) return;
			window.scrollTo({ top, behavior: "instant" });
			restoredScroll.current = true;
			observer.disconnect();
		};
		const observer = new ResizeObserver(restore);
		observer.observe(container);
		observer.observe(document.body);
		const frame = requestAnimationFrame(restore);
		return () => { cancelAnimationFrame(frame); observer.disconnect(); };
	}, [queryString]);
	const params = new URLSearchParams(queryString);
	const expandedId = params.get("expanded");
	const search = params.get("q") ?? "";
	const jurisdictionParam = params.get("jurisdiction") as Jurisdiction;
	const jurisdiction = JURISDICTION_ORDER.includes(jurisdictionParam) ? jurisdictionParam : "all";
	const audienceParam = params.get("audience") as AudienceFilter;
	const audience = ["judicial", "self-represented", "profession"].includes(audienceParam) ? audienceParam : "all";
	const sortMode: SortMode = params.get("sort") === "newest" ? "newest" : "jurisdiction";

	const needsDetails = expandedId !== null || search.trim() !== "";
	const [details, setDetails] = useState<{ status: DetailsStatus; requirements: ShownCourtRequirement[] }>({ status: "idle", requirements: [] });
	const detailsRequested = useRef(false);
	useEffect(() => {
		if (!needsDetails || detailsRequested.current) return;
		detailsRequested.current = true;
		fetch(COURT_REQUIREMENT_DETAILS_URL)
			.then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
			.then((body: { requirements: ShownCourtRequirement[] }) => setDetails({ status: "ready", requirements: body.requirements }))
			.catch(() => setDetails({ status: "error", requirements: [] }));
	}, [needsDetails]);

	const practiceNotes: CourtNote[] = useMemo(() => {
		return policies
			.filter((p) => p.type === "practice_note" && p.status !== "trashed")
			.map((p) => ({ ...p, courtName: extractCourtName(p) }));
	}, [policies]);
	const requirementsByPolicy = useMemo(() => {
		const groupedRequirements = new Map<string, CourtRequirementActor[]>();
		for (const requirement of requirements) {
			const existing = groupedRequirements.get(requirement.policyId) ?? [];
			existing.push(requirement);
			groupedRequirements.set(requirement.policyId, existing);
		}
		return groupedRequirements;
	}, [requirements]);
	const detailsByPolicy = useMemo(() => {
		const grouped = new Map<string, ShownCourtRequirement[]>();
		for (const requirement of details.requirements) {
			const existing = grouped.get(requirement.policyId) ?? [];
			existing.push(requirement);
			grouped.set(requirement.policyId, existing);
		}
		return grouped;
	}, [details.requirements]);

	const filteredNotes = useMemo(() => {
		const query = search.trim().toLowerCase();
		return practiceNotes.filter((note) => {
			if (jurisdiction !== "all" && note.jurisdiction !== jurisdiction) return false;
			if (!matchesAudience(note, audience, requirementsByPolicy.get(note.id))) return false;
			if (!query) return true;
			return [
				note.title,
				note.courtName,
				JURISDICTION_NAMES[note.jurisdiction],
				note.description,
				note.aiSummary,
				...note.tags,
				...(requirementsByPolicy.get(note.id) ?? []).map(({ actor }) => actor),
				...(detailsByPolicy.get(note.id) ?? []).flatMap((requirement) => [
					requirement.action, requirement.source.quote, requirement.source.locator,
					...requirement.conditions, ...requirement.exceptions, ...requirement.topics,
				]),
			]
				.filter(Boolean)
				.join(" ")
				.toLowerCase()
				.includes(query);
		});
	}, [audience, jurisdiction, practiceNotes, search, requirementsByPolicy, detailsByPolicy]);

	const grouped = useMemo(() => {
		const map = new Map<Jurisdiction, CourtNote[]>();
		for (const note of filteredNotes) {
			const list = map.get(note.jurisdiction) || [];
			list.push(note);
			map.set(note.jurisdiction, list);
		}
		for (const list of map.values()) {
			list.sort(newestFirst);
		}
		return map;
	}, [filteredNotes]);

	const jurisdictionsWithNotes = JURISDICTION_ORDER.filter((j) =>
		grouped.has(j),
	);
	const allJurisdictionsWithNotes = JURISDICTION_ORDER.filter((jurisdiction) =>
		practiceNotes.some((note) => note.jurisdiction === jurisdiction),
	);
	const jurisdictionsWithout = JURISDICTION_ORDER.filter(
		(jurisdiction) => !allJurisdictionsWithNotes.includes(jurisdiction),
	);
	const coverageGap = jurisdiction !== "all" && jurisdictionsWithout.includes(jurisdiction);
	const hasActiveFilters = search.trim() !== "" || jurisdiction !== "all" || audience !== "all";
	const judicialGuidanceCount = practiceNotes.filter((note) =>
		matchesAudience(note, "judicial", requirementsByPolicy.get(note.id)),
	).length;
	const sections = sortMode === "newest"
		? [{ id: "newest", title: "Newest guidance", notes: [...filteredNotes].sort(newestFirst) }]
		: jurisdictionsWithNotes.map((item) => ({
				id: item,
				title: JURISDICTION_NAMES[item],
				notes: grouped.get(item)!,
			}));

	function clearFilters() {
		updateCourtUrl({ q: null, jurisdiction: null, audience: null, expanded: null });
	}

	return (
		<div ref={containerRef}>
			<PageIntro
				title="Courts and tribunals"
				meta={<MetricStrip metrics={[
					{ value: practiceNotes.length, label: "instruments" },
					{ value: allJurisdictionsWithNotes.length, label: "jurisdictions" },
					{ value: judicialGuidanceCount, label: "for judicial officers" },
					{ value: requirements.length, label: "verified requirements" },
				]} />}
				description={
					<>
						<p>Verified practice notes, directions and guidance on AI use in Australian courts and tribunals.</p>
						{AUDIT_CTA_ENABLED ? (
							<p className="mt-1">
								Need a timestamped, SHA-256-provenanced court compliance pack for a matter or firm audit?{" "}
								<a
									href={`${AUDIT_URL}/pack?pack=court`}
									rel="noopener noreferrer"
									className="text-primary underline underline-offset-4 hover:text-foreground"
								>
									Open Court AI Readiness Pack on Policai Audit →
								</a>
							</p>
						) : null}
					</>
				}
			/>

			<FilterBar
				label="Find court guidance"
				shown={filteredNotes.length}
				total={practiceNotes.length}
				noun="instruments"
				active={hasActiveFilters}
				onClear={clearFilters}
			>
				<FilterSearch
					label="Search court guidance"
					placeholder="Search court, instrument or topic"
					value={search}
					onChange={(q) => updateCourtUrl({ q })}
				/>
				<FilterSelect label="Filter by jurisdiction" value={jurisdiction} onChange={(value) => updateCourtUrl({ jurisdiction: value })}>
					<option value="all">All jurisdictions</option>
					{JURISDICTION_ORDER.map((item) => (
						<option key={item} value={item}>{JURISDICTION_NAMES[item]}</option>
					))}
				</FilterSelect>
				<FilterSelect label="Filter by audience" value={audience} onChange={(value) => updateCourtUrl({ audience: value })}>
					<option value="all">All audiences</option>
					<option value="judicial">Judicial officers</option>
					<option value="self-represented">Self-represented people</option>
					<option value="profession">Legal professionals</option>
				</FilterSelect>
				<FilterSelect label="Sort guidance" value={sortMode} onChange={(sort) => updateCourtUrl({ sort })}>
					<option value="jurisdiction">By jurisdiction</option>
					<option value="newest">Newest first</option>
				</FilterSelect>
			</FilterBar>

			{filteredNotes.length === 0 && !coverageGap ? (
				<NoResultsState query={search.trim() || undefined} className="border-t-0" />
			) : sections.map((section) => {
				const sectionJurisdiction = section.id === "newest" ? null : section.id as Jurisdiction;
				return (
					<section key={section.id}>
						<h2 className="flex h-9 items-center gap-2 border-b border-[var(--rule-hair)] bg-muted/40 px-4 text-[0.8125rem] font-medium text-foreground sm:px-5">
							<span
								aria-hidden="true"
								className="h-2 w-2 shrink-0 rounded-full"
								style={{ background: sectionJurisdiction ? jurisdictionAccent(sectionJurisdiction) : "var(--primary)" }}
							/>
							{section.title}{" "}
							<span className="font-normal tabular-nums text-muted-foreground">
								{section.notes.length}
							</span>
						</h2>

						<div>
							{section.notes.map((note) => {
								const isExpanded = expandedId === note.id;
								const primaryDate = getPrimaryPolicyDate(note);
								const noteRequirementCount = requirementsByPolicy.get(note.id)?.length ?? 0;
								const noteRelated = relatedByPolicy[note.id] ?? [];
								const noteAnalyses = analysesByPolicy[note.id] ?? [];
								return (
									<div
										key={note.id}
										className={cn(
											"group/court content-auto border-b border-[var(--rule-hair)] transition-colors duration-[var(--dur-fast)]",
											isExpanded ? "bg-[var(--row-hover)]" : "hover:bg-[var(--row-hover)]",
										)}
									>
										<button
											type="button"
											id={`court-toggle-${note.id}`}
											aria-expanded={isExpanded}
											aria-controls={`court-panel-${note.id}`}
											onClick={() => updateCourtUrl({ expanded: isExpanded ? null : note.id })}
											className="grid min-h-11 w-full grid-cols-[1rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-4 py-2 text-left sm:px-5 md:grid-cols-[1rem_minmax(0,1fr)_auto_9.5rem]"
										>
											{isExpanded ? (
												<ChevronDown aria-hidden="true" className="h-4 w-4 text-primary" />
											) : (
												<ChevronRight aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
											)}
											<span className="min-w-0">
												<span className="block text-[0.8125rem] font-medium leading-5 text-foreground md:truncate">
													{note.title}
												</span>
												<span className="block truncate text-xs leading-5 text-muted-foreground">
													{note.courtName} · {instrumentLabel(note)}
												</span>
											</span>
											<span className="col-start-2 flex flex-wrap items-center gap-2 md:col-start-auto">
												{isInEffectActive(note.status, note.dates) ? null : (
													<StatusPill status={note.status} dates={note.dates} />
												)}
												<span className="text-xs tabular-nums text-muted-foreground md:hidden">
													{getPolicyDateTypeName(primaryDate.type)}{" "}
													{formatPolicyDate(primaryDate, { short: true })}
												</span>
											</span>
											<span className="hidden text-right text-xs leading-4 tabular-nums text-muted-foreground md:block">
												{getPolicyDateTypeName(primaryDate.type)}
												<span className="block text-[0.8125rem] text-foreground/80">{formatPolicyDate(primaryDate, { short: true })}</span>
											</span>
										</button>

										<div id={`court-panel-${note.id}`} role="region" aria-labelledby={`court-toggle-${note.id}`} hidden={!isExpanded}>
										{isExpanded && (
											<div className="space-y-4 pb-5 pl-11 pr-4 pt-1 sm:pl-12 sm:pr-5">
												{(note.aiSummary || note.description) && (
													<p className="max-w-[72ch] text-sm leading-6 text-foreground/90">
														<span className="sr-only">Overview: </span>
														{note.aiSummary || note.description}
													</p>
												)}

												<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
													<SourceState verification={note.verification} />
													{note.sourceUrl && (
														<a
															href={note.sourceUrl}
															target="_blank"
															rel="noopener noreferrer"
															className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
														>
															Source document
															<ExternalLink aria-hidden="true" className="h-3 w-3" />
														</a>
													)}
													<Link
														href={`/policies/${note.id}`}
														onClick={() => window.history.replaceState({ ...window.history.state, courtsScroll: window.scrollY }, "")}
														className="text-xs font-medium text-primary underline-offset-4 hover:underline"
													>
														View full record
													</Link>
												</div>

												{note.verification.checkedAt && (
													<p className="text-xs leading-5 text-muted-foreground">Record source checked: {auDate(new Date(note.verification.checkedAt), { day: "numeric", month: "long", year: "numeric", timeZone: "Australia/Sydney" })}. Collection freshness is not a new editorial review of this record. Always check the official source.</p>
												)}
												{noteRequirementCount > 0 && details.status !== "ready" ? (
													<p className="text-xs text-muted-foreground" role="status">
														{details.status === "error"
															? "The verified requirements could not be loaded. They are on the full record."
															: `Loading ${noteRequirementCount} verified requirements…`}
													</p>
												) : (
													<CourtRequirementsList title={note.title} requirements={detailsByPolicy.get(note.id) ?? []} />
												)}

												{noteRelated.length > 0 ? (
													<div>
														<h3 className="text-xs font-medium text-foreground">Related instruments</h3>
														<ul className="mt-1.5 rounded-md border border-[var(--rule-hair)] bg-background">
															{noteRelated.map((item) => (
																<li key={item.id} className="flex min-h-10 flex-wrap items-center justify-between gap-x-3 border-b border-[var(--rule-hair)] px-3 py-1.5 last:border-b-0">
																	<Link
																		href={`/policies/${item.id}`}
																		onClick={() => window.history.replaceState({ ...window.history.state, courtsScroll: window.scrollY }, "")}
																		className="min-w-0 text-[0.8125rem] font-medium text-primary underline-offset-4 hover:underline"
																	>
																		{item.title}
																	</Link>
																	<span className="text-xs text-muted-foreground">
																		{getJurisdictionName(item.jurisdiction)} · {getPolicyTypeName(item.type)}
																	</span>
																</li>
															))}
														</ul>
														<Link
															href={`/policies/${note.id}`}
															onClick={() => window.history.replaceState({ ...window.history.state, courtsScroll: window.scrollY }, "")}
															className="mt-2 inline-block text-xs font-medium text-primary underline-offset-4 hover:underline"
														>
															All related on the full record
														</Link>
													</div>
												) : null}

												{noteAnalyses.length > 0 ? (
													<div>
														<h3 className="text-xs font-medium text-foreground">Analysis citing this record</h3>
														<ul className="mt-1.5 rounded-md border border-[var(--rule-hair)] bg-background">
															{noteAnalyses.map((article) => (
																<li key={article.slug} className="flex min-h-10 flex-wrap items-center justify-between gap-x-3 border-b border-[var(--rule-hair)] px-3 py-1.5 last:border-b-0">
																	<Link
																		href={`/analysis/${article.slug}`}
																		className="min-w-0 text-[0.8125rem] font-medium text-primary underline-offset-4 hover:underline"
																	>
																		{article.title}
																	</Link>
																	<span className="text-xs text-muted-foreground">
																		Published{" "}
																		<time dateTime={article.publishedAt}>
																			{formatPolicyDate({
																				type: "published",
																				date: article.publishedAt,
																				precision: "day",
																			})}
																		</time>
																	</span>
																</li>
															))}
														</ul>
													</div>
												) : null}

												{note.content && (
													<div>
														<h3 className="text-xs font-medium text-foreground">Key details</h3>
														<p className="mt-1 max-w-[72ch] text-sm leading-6 text-muted-foreground">
															{note.content}
														</p>
													</div>
												)}

												{note.tags.length > 0 && (
													<div className="flex flex-wrap gap-1.5">
														{note.tags
															.filter((t) => t !== "courts" && t !== "judicial")
															.map((tag) => (
																<span
																	key={tag}
																	className="inline-flex h-[22px] items-center rounded-full border border-border px-2 text-xs text-muted-foreground"
																>
																	{tag}
																</span>
															))}
													</div>
												)}

											</div>
										)}
										</div>
									</div>
								);
							})}
						</div>
					</section>
				);
			})}

			{((sortMode === "jurisdiction" && !hasActiveFilters && jurisdictionsWithout.length > 0) || coverageGap) && (
				<section className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--rule-hair)] px-4 py-3 sm:px-5">
					<h2 className="text-[0.8125rem] font-medium text-foreground">
						No currently verified instruments
					</h2>
					<ul className="flex flex-wrap gap-1.5">
						{(coverageGap ? [jurisdiction as Jurisdiction] : jurisdictionsWithout).map((j) => (
							<li
								key={j}
								className="inline-flex h-[22px] items-center rounded-full border border-dashed border-[var(--rule)] px-2 text-xs text-muted-foreground"
							>
								{JURISDICTION_NAMES[j]}
							</li>
						))}
					</ul>
					<p className="w-full max-w-[80ch] text-xs leading-5 text-muted-foreground">
						Policai does not currently have a verified public AI practice note
						for these jurisdictions. Records awaiting re-verification are
						withheld until their official source evidence is current.
					</p>
				</section>
			)}

			{analysis}
		</div>
	);
}
