# Citing a record

`/policies/[id]` shows a "Cite this record" block under the related
instruments. It gives three lines, each with a copy button, plus one collapsed
disclosure:

1. **Primary source.** A suggested citation to the instrument itself.
2. **This record.** The record's title, its Policai permalink and, when the
   record has a `lastReviewedAt`, the Sydney date it was last verified.
3. **Markdown.** A Markdown link to the record, for a note, issue or pull
   request, with the same verification date suffix.
4. **BibTeX** (collapsed). A `@misc` entry, for a reference manager.

The block is labelled "Suggested citation. Check it against the source." The
citation is built from the record's fields, never from the source document, so
a reader must check it before relying on it. Court requirements have no
citation block.

## Code

- `src/lib/cite.ts` is pure. `citeRecord(policy)` returns `{ citation,
  permalink, markdown, bibtex }` as finished text. `CITATION_PATTERNS` maps
  every `PolicyType` to a pattern, so a new policy type fails the typecheck
  until it has one.
- `src/components/related/cite-this-record.tsx` is a server component. All
  four outputs are in the server HTML, so the block reads the same without
  JavaScript.
- `src/components/copy-text-button.tsx` is the only client component. It takes
  the finished text as a prop, and the server page imports nothing else from
  it (see the client-boundary rule in `AGENTS.md`).

## Patterns

| Policy type | Pattern | Output |
| --- | --- | --- |
| `legislation`, `regulation` | short title | `Title (Jurisdiction)` when the record's title ends in a four-digit year; otherwise the document pattern |
| every other type | document | `Author, Title (Type, Date) <sourceUrl>` |

- **Short title** follows the AGLC4 shape for Acts, delegated legislation and
  Bills, without a pinpoint. The year comes from the title,
  never from a record date, because the primary date of an Act is often its
  commencement. Jurisdictions print as Cth, NSW, Vic, Qld, WA, SA, Tas, ACT
  and NT.
- **Document** follows the AGLC4 shape for reports and internet materials.
  `Author` is the record's agencies: one name, two joined by "and", three as
  "A, B and C", and more than three as the first name followed by "et al". A
  record with no agency starts at the title. `Type` is the policy type's
  display name. `Date` is the record's primary date.
- **Date precision.** The date goes through `formatPolicyDate`, so a
  day-precision date prints "1 May 2024", a month-precision date "May 2024"
  and a year-precision date "2024". A month or year date never prints a day.

## Machine-readable formats

- **Markdown** is `[<Title>](<policai permalink>)`, with ` (verified <Sydney
  date>)` appended when the record has a `lastReviewedAt`, the same date the
  "This record" line claims. Square brackets in a title are escaped, so a
  title with a `[draft]` marker still renders as one link.
- **BibTeX** is a `@misc` entry keyed `policai_<id>`, with the record id
  reduced to letters, digits and underscores. `author` is every agency joined
  with " and ", or `howpublished = {Policai register record}` when the record
  names no agency. `year` comes from the primary date, not the verification
  date. `url` is the record's `sourceUrl`, and is left out when it has none.
  `note` carries the Policai permalink and, when present, the verification
  date. Backslashes, braces and the other BibTeX specials are escaped in the
  title and the agencies, so an imported entry parses the same as the record.

## What is approximate

- **Plain text.** AGLC4 italicises the titles of Acts and documents. The
  copied text carries no italics.
- **Legislation and regulation whose title is a description.** A record such
  as "Electoral (Miscellaneous) Amendment Act 2024 — AI-generated electoral
  advertisements" or "Online safety industry codes covering generative AI and
  AI companions" has no short title in the data, so it gets the document
  pattern, which is not an AGLC4 legislation citation.
- **Legislative instruments.** The short-title pattern assumes the record
  title is the instrument's registered title.
- **Practice notes.** AGLC4 cites a practice note by court, number and title.
  The register does not hold the number as a field, and some `practice_note`
  records are guidelines for litigants, so they get the document pattern with
  the type "Practice Note".
- **Document type.** The register's type name ("Guideline", "Framework",
  "Tool", "Funding Program") stands in for the document type that AGLC4 takes
  from the document itself.
- **Date.** The primary date can be a commencement, amendment or issue date,
  not the publication date AGLC4 expects.
- **Author.** Agencies are the bodies the register links to the record. They
  are usually, but not always, the publishing body.
- **Markdown.** The Markdown line is a link, not a citation. It carries the
  record title and the verification date, and nothing about the instrument.
- **BibTeX.** The entry type is `@misc`, because the register holds no
  journal, publisher or document-type field. Corporate authors are not
  double-braced, so a style that lower-cases corporate names will still
  treat them as personal names. The `year` is the primary date's year, which
  for an Act is often its commencement year.

## Tests

`src/lib/cite.test.ts` asserts the exact string for every `PolicyType` at every
date precision, each jurisdiction abbreviation, the author forms, the permalink
line, the Markdown link and the BibTeX entry, each with and without a
verification date, plus the escaping and missing-field edges.
`src/components/related/cite-this-record.test.tsx` asserts the server HTML, the
collapsed BibTeX disclosure and what each button copies.
