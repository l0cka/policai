"use client";

import { useCallback, useSyncExternalStore, useMemo, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { CourtRequirementsList } from "./court-requirements-list";
import { ExternalLink } from "lucide-react";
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
import { A2J_URL, AUDIT_CTA_ENABLED, AUDIT_URL } from "@/lib/site-nav";
import { jurisdictionAccent } from "@/lib/jurisdiction-accent";
import type { CourtAnalysisLink } from "@/lib/court-cross-links";
import type { RelatedInstrument } from "@/lib/related-policies";
import { isInEffectActive, StatusDot, StatusPill, SourceState } from "@/components/policy-indicators";
import { ListRow, reviewLabel } from "@/components/list-row";
import { precisionDateTime } from "@/lib/this-week";
import { MetricStrip, PageIntro } from "@/components/layout";
import { NoResultsState } from "@/components/ui/empty-state";
import { FilterBar, FilterSearch, FilterSelect } from "@/components/filter-bar";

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
	const actorPatterns = {
		profession: /\b(?:legal practitioners?|practitioners?|lawyers?|legal representatives?|professional representatives?)\b/i,
		judicial: /\b(?:judicial officers?|judges?|judiciary)\b/i,
		"self-represented": /\b(?:self[- ]represented|unrepresented|litigants in person|non[- ]lawyers)\b/i,
	};
	return requirements.some(({ actor }) => actorPatterns[audience].test(actor.replace(/\bnon[- ]lawyers?\b/gi, audience === "profession" ? "" : "$&")));
}

type CourtFilterKey = "q" | "jurisdiction" | "audience";

interface CourtFilterState {
	q: string;
	jurisdiction: Jurisdiction | "all";
	audience: AudienceFilter;
}

interface CourtFilterContext {
	requirementsByPolicy: Map<string, CourtRequirementActor[]>;
	detailsByPolicy: Map<string, ShownCourtRequirement[]>;
}

interface CourtRecovery {
	key: CourtFilterKey;
	label: string;
	count: number;
}

const COURT_FILTER_KEYS: CourtFilterKey[] = ["q", "jurisdiction", "audience"];

const COURT_RECOVERY_LABELS: Record<CourtFilterKey, string> = {
	q: "Clear search",
	jurisdiction: "Show all jurisdictions",
	audience: "Show all audiences",
};

const COURT_RECOVERY_STABILITY: Record<CourtFilterKey, number> = {
	audience: 0,
	jurisdiction: 1,
	q: 2,
};

function courtNoteMatchesFilters(note: CourtNote, filters: CourtFilterState, context: CourtFilterContext): boolean {
	if (filters.jurisdiction !== "all" && note.jurisdiction !== filters.jurisdiction) return false;
	if (!matchesAudience(note, filters.audience, context.requirementsByPolicy.get(note.id))) return false;
	const query = filters.q.trim().toLowerCase();
	if (!query) return true;
	return [
		note.title,
		note.courtName,
		JURISDICTION_NAMES[note.jurisdiction],
		note.description,
		note.aiSummary,
		...note.tags,
		...(context.requirementsByPolicy.get(note.id) ?? []).map(({ actor }) => actor),
		...(context.detailsByPolicy.get(note.id) ?? []).flatMap((requirement) => [
			requirement.action, requirement.source.quote, requirement.source.locator,
			...requirement.conditions, ...requirement.exceptions, ...requirement.topics,
		]),
	]
		.filter(Boolean)
		.join(" ")
		.toLowerCase()
		.includes(query);
}

function relaxCourtFilters(filters: CourtFilterState, key: CourtFilterKey): CourtFilterState {
	if (key === "q") return { ...filters, q: "" };
	if (key === "jurisdiction") return { ...filters, jurisdiction: "all" };
	return { ...filters, audience: "all" };
}

function suggestCourtRecoveries(notes: readonly CourtNote[], filters: CourtFilterState, context: CourtFilterContext): CourtRecovery[] {
	const activeKeys = COURT_FILTER_KEYS.filter((key) =>
		key === "q" ? filters.q.trim() !== "" : filters[key] !== "all",
	);
	if (activeKeys.length < 2) return [];
	const candidates: CourtRecovery[] = [];
	for (const key of activeKeys) {
		const count = notes
			.filter((note) => courtNoteMatchesFilters(note, relaxCourtFilters(filters, key), context))
			.length;
		if (count > 0) candidates.push({ key, label: COURT_RECOVERY_LABELS[key], count });
	}
	return candidates.sort(
		(a, b) =>
			b.count - a.count ||
			COURT_RECOVERY_STABILITY[a.key] - COURT_RECOVERY_STABILITY[b.key],
	);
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

export const COURT_REQUIREMENT_DETAILS_URL = "/courts/requirements.json";
type DetailsStatus = "idle" | "loading" | "ready" | "error";

function updateCourtUrl(values: Record<string, string | null>) {
	const url = new URL(window.location.href);
	for (const [key, value] of Object.entries(values)) {
		const isDefault = ((key === "jurisdiction" || key === "audience") && value === "all") || (key === "sort" && value === "jurisdiction");
		if (value && !isDefault) url.searchParams.set(key, value);
		else url.searchParams.delete(key);
	}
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
	const loadDetails = useCallback(() => {
		detailsRequested.current = true;
		setDetails({ status: "loading", requirements: [] });
		fetch(COURT_REQUIREMENT_DETAILS_URL)
			.then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
			.then((body: { requirements: ShownCourtRequirement[] }) => setDetails({ status: "ready", requirements: body.requirements }))
			.catch(() => {
				detailsRequested.current = false;
				setDetails({ status: "error", requirements: [] });
			});
	}, []);
	useEffect(() => {
		if (!needsDetails || detailsRequested.current) return;
		loadDetails();
	}, [needsDetails, loadDetails]);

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
		const filters: CourtFilterState = { q: search, jurisdiction, audience };
		const context: CourtFilterContext = { requirementsByPolicy, detailsByPolicy };
		return practiceNotes.filter((note) => courtNoteMatchesFilters(note, filters, context));
	}, [audience, jurisdiction, practiceNotes, search, requirementsByPolicy, detailsByPolicy]);

	const recoveries = useMemo(() => {
		if (filteredNotes.length > 0) return [];
		return suggestCourtRecoveries(
			practiceNotes,
			{ q: search, jurisdiction, audience },
			{ requirementsByPolicy, detailsByPolicy },
		);
	}, [filteredNotes.length, practiceNotes, search, jurisdiction, audience, requirementsByPolicy, detailsByPolicy]);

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

	const courtPackHref =
		jurisdiction !== "all"
			? `${AUDIT_URL}/pack?pack=court&j=${encodeURIComponent(jurisdiction)}`
			: `${AUDIT_URL}/pack?pack=court`;

	function clearFilters() {
		updateCourtUrl({ q: null, jurisdiction: null, audience: null, expanded: null });
		document.getElementById("filter-results")?.focus({ preventScroll: true });
	}

	function relaxFilter(key: CourtFilterKey) {
		if (key === "q") updateCourtUrl({ q: null });
		else if (key === "jurisdiction") updateCourtUrl({ jurisdiction: "all" });
		else updateCourtUrl({ audience: "all" });
		document.getElementById("filter-results")?.focus({ preventScroll: true });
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
									href={courtPackHref}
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

			{audience === "self-represented" ? (
				<aside
					aria-label="Access to justice resources"
					className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-[var(--rule-hair)] bg-[var(--chrome)]/50 px-4 py-3 text-xs text-muted-foreground sm:px-5"
				>
					<p className="min-w-0 max-w-[72ch] leading-5">
						Looking for legal aid, community legal centres, or technology access-to-justice updates for self-represented people?
					</p>
					<div className="flex flex-wrap items-center gap-x-4 gap-y-1">
						<a
							href={`${A2J_URL}/?stream=tech_justice#radar-feed`}
							target="_blank"
							rel="noopener noreferrer"
							className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
						>
							Tech &amp; justice radar on Policai A2J
							<ExternalLink aria-hidden="true" className="h-3 w-3" />
						</a>
						<a
							href={`${A2J_URL}/sector`}
							target="_blank"
							rel="noopener noreferrer"
							className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
						>
							A2J sector directory
							<ExternalLink aria-hidden="true" className="h-3 w-3" />
						</a>
					</div>
				</aside>
			) : null}

			{filteredNotes.length === 0 && !coverageGap ? (
				<>
					<NoResultsState query={search.trim() || undefined} className="border-t-0" />
					{recoveries.length > 0 ? (
						<div
							role="group"
							aria-label="Recover instruments by removing a filter"
							className="flex flex-wrap items-center justify-center gap-2 border-x border-b border-[var(--rule-hair)] bg-card/50 px-6 py-5"
						>
							{recoveries.map((recovery) => (
								<button
									key={recovery.key}
									type="button"
									onClick={() => relaxFilter(recovery.key)}
									className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-primary/35 bg-secondary px-3 text-xs font-medium text-primary transition-colors duration-[var(--dur-fast)] hover:border-primary pointer-coarse:min-h-11"
								>
									{recovery.label}{' '}
									<span className="text-muted-foreground tabular-nums">
										({recovery.count} {recovery.count === 1 ? "instrument" : "instruments"})
									</span>
								</button>
							))}
						</div>
					) : null}
				</>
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
									<ListRow
										key={note.id}
										marker={<StatusDot status={note.status} dates={note.dates} />}
										title={note.title}
										action={{
											kind: "disclosure",
											id: `court-toggle-${note.id}`,
											controls: `court-panel-${note.id}`,
											expanded: isExpanded,
											onToggle: () => updateCourtUrl({ expanded: isExpanded ? null : note.id }),
										}}
										review={reviewLabel(note.verification.status)}
										flags={isInEffectActive(note.status, note.dates) ? null : <StatusPill status={note.status} dates={note.dates} />}
										summary={note.courtName}
										kind={instrumentLabel(note)}
										place={JURISDICTION_NAMES[note.jurisdiction]}
										date={{
											label: formatPolicyDate(primaryDate, { short: true }),
											dateTime: precisionDateTime(primaryDate.date, primaryDate.precision ?? "day"),
											title: getPolicyDateTypeName(primaryDate.type),
										}}
									>
										<div id={`court-panel-${note.id}`} role="region" aria-labelledby={`court-toggle-${note.id}`} hidden={!isExpanded}>
										{isExpanded && (
											<div className="space-y-4 pb-5 pl-9 pr-4 pt-1 sm:pl-10 sm:pr-5 md:pl-11">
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
													{AUDIT_CTA_ENABLED ? (
														<a
															href={`${AUDIT_URL}/pack?pack=court&policies=${encodeURIComponent(note.id)}`}
															target="_blank"
															rel="noopener noreferrer"
															className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
														>
															Include in Court Audit Pack
															<ExternalLink aria-hidden="true" className="h-3 w-3" />
														</a>
													) : null}
												</div>

												{note.verification.checkedAt && (
													<p className="text-xs leading-5 text-muted-foreground">Record source checked: {auDate(new Date(note.verification.checkedAt), { day: "numeric", month: "long", year: "numeric", timeZone: "Australia/Sydney" })}. Collection freshness is not a new editorial review of this record. Always check the official source.</p>
												)}
												{noteRequirementCount > 0 && details.status !== "ready" ? (
													<p className="text-xs text-muted-foreground" role="status">
														{details.status === "error" ? (
															<>
																The verified requirements could not be loaded. They are on the full record.{" "}
																<button
																	type="button"
																	onClick={loadDetails}
																	className="font-medium text-primary underline-offset-4 hover:underline"
																>
																	Try again
																</button>
															</>
														) : (
															`Loading ${noteRequirementCount} verified requirements…`
														)}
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
									</ListRow>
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
