// What the Worker needs from each data file. Everything else in a file is for
// the collector, the editor or CI, which read the repository copy.
// src/lib/bundle-projection.test.ts checks that public reads are the same.

const NEVER_READ = new Set([
	"data/mcp-audit-log.json",
	"data/reconfirmations.json",
	"data/source-review-batches.json",
]);

const OPEN_REVIEW_STATUSES = new Set(["pending_review", "approved"]);

const CLOSED_REVIEW_WORKING_FIELDS = [
	"analysis",
	"approvalNotes",
	"decision",
	"notes",
	"proposal",
	"sourceEvidence",
];

function omit(record, fields) {
	return Object.fromEntries(
		Object.entries(record).filter(([key]) => !fields.includes(key)),
	);
}

/** A closed review still decides how its linked development reads. */
function projectSourceReview(review) {
	if (OPEN_REVIEW_STATUSES.has(review.status)) return review;
	const projected = omit(review, CLOSED_REVIEW_WORKING_FIELDS);
	if (projected.proposedRecord) {
		projected.proposedRecord = omit(projected.proposedRecord, ["content", "aiSummary"]);
	}
	return projected;
}

const PROJECTIONS = {
	"data/source-reviews.json": (reviews) => reviews.map(projectSourceReview),
	"data/watch-state.json": ({ lastCheckedBySource, sourceHealth }) => ({
		lastCheckedBySource,
		sourceHealth,
	}),
};

/** The text to bundle for a repository file, or null to leave the file out. */
export function projectForWorker(file, text) {
	if (NEVER_READ.has(file)) return null;
	if (!file.endsWith(".json")) return text;
	const data = JSON.parse(text);
	return JSON.stringify(PROJECTIONS[file]?.(data) ?? data);
}
