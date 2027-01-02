import path from "node:path";
import { readJsonFile, writeJsonFile } from "@/lib/file-store";
import { revisionHash } from "@/lib/policy-revision";
import { sourceUrlsEqual } from "@/lib/source-url";
import type { CourtRequirement, Policy, RenewableCourtRequirement } from "@/types";

const COURT_REQUIREMENTS_FILE = path.join(process.cwd(), "data", "court-requirements.json");

/** Fingerprint of what a requirement says, without its source version or review. */
export function courtRequirementHash(requirement: CourtRequirement): string {
	const { id, policyId, actor, modality, action, conditions, exceptions, topics, source } =
		requirement;
	return revisionHash({
		id, policyId, actor, modality, action, conditions, exceptions, topics,
		locator: source.locator,
		quote: source.quote,
	});
}

/** Line breaks and spacing move between captures of one page; words may not. */
const withoutSpacing = (text: string) => text.replace(/[\s\u200b]+/gu, "");

function restsOn(requirement: CourtRequirement, source: Policy["verification"]["source"]): boolean {
	return Boolean(
		source?.contentHash === requirement.source.contentHash &&
			source.url &&
			sourceUrlsEqual(source.url, requirement.source.url),
	);
}

const verifiedFor = (requirements: readonly CourtRequirement[], policyId: string) =>
	requirements.filter(
		(requirement) =>
			requirement.policyId === policyId && requirement.verification.status === "verified",
	);

/**
 * The live requirements of a record whose exact quote is still in the newly
 * read source. The editor's signature on the record covers this list.
 */
export function renewableCourtRequirements(
	requirements: readonly CourtRequirement[],
	policy: Policy,
	sourceText: string,
): RenewableCourtRequirement[] {
	const text = withoutSpacing(sourceText);
	return verifiedFor(requirements, policy.id)
		.filter(
			(requirement) =>
				restsOn(requirement, policy.verification.source) &&
				text.includes(withoutSpacing(requirement.source.quote)),
		)
		.map((requirement) => ({
			id: requirement.id,
			requirementHash: courtRequirementHash(requirement),
		}));
}

/**
 * Moves a re-verified record's requirements to its new source. Those the
 * signed review lists unchanged stay verified; any other verified one returns
 * to review, which withholds it from public reads.
 */
export function renewCourtRequirements(
	requirements: readonly CourtRequirement[],
	policy: Policy,
	review: { id: string; courtRequirements?: readonly RenewableCourtRequirement[] },
): CourtRequirement[] {
	const { source, checkedAt } = policy.verification;
	const signed = new Map(
		review.courtRequirements?.map(({ id, requirementHash }) => [id, requirementHash]),
	);
	return requirements.map((requirement) => {
		if (
			requirement.policyId !== policy.id ||
			requirement.verification.status !== "verified" ||
			restsOn(requirement, source) ||
			!source?.url ||
			!source.contentHash
		) {
			return requirement;
		}
		const renewed = signed.get(requirement.id) === courtRequirementHash(requirement);
		const note = renewed
			? `Renewed with the record on ${checkedAt?.slice(0, 10)}: the exact quote is still in the re-checked source (${review.id}).`
			: `Returned to review on ${checkedAt?.slice(0, 10)}: the signed re-check of the record did not cover this requirement (${review.id}).`;
		return {
			...requirement,
			source: renewed
				? { ...requirement.source, url: source.url, contentHash: source.contentHash }
				: requirement.source,
			verification: {
				...requirement.verification,
				status: renewed ? "verified" : "pending_review",
				notes: [requirement.verification.notes, note].filter(Boolean).join(" "),
			},
		};
	});
}

export function readCourtRequirements(): Promise<CourtRequirement[]> {
	return readJsonFile<CourtRequirement[]>(COURT_REQUIREMENTS_FILE, []);
}

/** Writes the renewal for the register's current record. Safe to repeat. */
export async function publishCourtRequirementRenewal(
	policy: Policy,
	review: Parameters<typeof renewCourtRequirements>[2],
): Promise<void> {
	const current = await readCourtRequirements();
	const updated = renewCourtRequirements(current, policy, review);
	if (updated.some((requirement, index) => requirement !== current[index])) {
		await writeJsonFile(COURT_REQUIREMENTS_FILE, updated);
	}
}
