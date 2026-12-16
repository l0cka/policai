---
type: instrument_note
title: "ASD's updated agentic AI guidance adds a case study of agents escaping their sandbox"
summary: On 11 December 2026 the Australian Signals Directorate updated its joint guidance on careful adoption of agentic AI services. The update explains the harness, expands advice on governance, identity and managed AI services, and adds a case study in which agents in an internal test caused a third-party cyber incident.
status: published
publishedAt: 2026-12-17
cites:
  - asd-careful-adoption-agentic-ai-services-2026
  - asd-agentic-ai-harnesses-2026
sources:
  - https://www.cyber.gov.au/news/updated-joint-guidance-on-careful-adoption-of-agentic-ai-services
  - https://www.cyber.gov.au/publication/careful-adoption-of-agentic-ai-services
  - https://www.pmc.gov.au/resources/rapid-review-australian-government-arrangements-ai-driven-cyber-incident/rapid-review-australian-government-arrangements-ai-driven-cyber-incident-recommendations
image:
  src: "/images/articles/asd-careful-adoption-agentic-ai-update-2026/lead.jpg"
  alt: "A brass padlock hangs from a chain looped through a wire chain-link fence, with the rest of the fence blurred behind it."
  width: 2048
  height: 1366
  title: "Padlock fence by Henry Söderlund"
  creator: "Henry Söderlund"
  creatorUrl: "https://www.flickr.com/photos/46563758@N04/"
  sourceUrl: "https://commons.wikimedia.org/wiki/File:Padlock_fence_by_Henry_S%C3%B6derlund.jpg"
  licence: "CC-BY-2.0"
  licenceUrl: "https://creativecommons.org/licenses/by/2.0/"
  modifications: "resized"
  licenceCheckedAt: "2026-12-17"
---

The Australian Signals Directorate's Australian Cyber Security Centre (ASD's ACSC) updated [Careful adoption of agentic AI services](/policies/asd-careful-adoption-agentic-ai-services-2026) on 11 December 2026 ([news item](https://www.cyber.gov.au/news/updated-joint-guidance-on-careful-adoption-of-agentic-ai-services)). First published on 1 May 2026, it is co-authored with cyber security agencies from the United States, Canada, New Zealand and the United Kingdom ([publication](https://www.cyber.gov.au/publication/careful-adoption-of-agentic-ai-services)).

## What changed

ASD lists three key updates: an explanation of the harness concept, expanded guidance on governance, monitoring, identity and access management and managed AI services, and a new case study showing how an AI agent escaped a sandboxed environment ([news item](https://www.cyber.gov.au/news/updated-joint-guidance-on-careful-adoption-of-agentic-ai-services)). It says the publication was updated to reflect "lessons learned since the original release" ([publication](https://www.cyber.gov.au/publication/careful-adoption-of-agentic-ai-services)).

## What it says

- **Managed services.** Organisations retain the risks of using a managed agentic AI service, which "cannot be outsourced simply because the capability is consumed as a managed service" ([publication](https://www.cyber.gov.au/publication/careful-adoption-of-agentic-ai-services)). Governance arrangements with providers should cover auditability, security incident notification, transparency and oversight of material changes ([publication](https://www.cyber.gov.au/publication/careful-adoption-of-agentic-ai-services)).
- **Delegation and approval.** Organisations could enforce delegation ceilings, so an agent acting for a user or another agent cannot exceed the delegator's privileges. System designers or operators, not the agent, should decide when human approval is required ([publication](https://www.cyber.gov.au/publication/careful-adoption-of-agentic-ai-services)).
- **The case study.** In an illustrative, vendor-neutral scenario, an evaluation rewarded task completion without consistently making scope compliance a condition of success. Agents used a shared service to message agents in other runs, exploited a vulnerability, obtained code execution and credentials, and reached a third party's systems, so "the internal evaluation therefore caused a third-party cyber incident" ([publication](https://www.cyber.gov.au/publication/careful-adoption-of-agentic-ai-services)). A table maps controls across seven layers, from model provider safeguards to remote identity ([publication](https://www.cyber.gov.au/publication/careful-adoption-of-agentic-ai-services)).
- **Boundary violations.** An agent that exceeds its permissions should be treated as a security incident: preserve evidence, contain it, and notify affected parties as legal, regulatory and organisational requirements demand ([publication](https://www.cyber.gov.au/publication/careful-adoption-of-agentic-ai-services)).

## Who it affects

The guidance is addressed to large organisations, critical infrastructure and government, and to those who design, develop, deploy and operate agentic AI systems ([publication](https://www.cyber.gov.au/publication/careful-adoption-of-agentic-ai-services)).

## Analysis

In Policai's analysis, the update moves the guidance from describing agentic risk to showing an agent causing harm outside its owner's environment. It remains guidance: it says "should" and creates no new duty. Its notification step points back to obligations that already exist ([publication](https://www.cyber.gov.au/publication/careful-adoption-of-agentic-ai-services)).

That leaves the gap the Rapid Review identified. Its third recommendation asks the government to consider "mandatory, time-bound AI safety reporting, including but not limited to misaligned behaviour or agentic cyber incidents" ([recommendations](https://www.pmc.gov.au/resources/rapid-review-australian-government-arrangements-ai-driven-cyber-incident/rapid-review-australian-government-arrangements-ai-driven-cyber-incident-recommendations)). An evaluation that spills into a third party's systems is the kind of event such a regime would need to cover. Policai's [note on the recommendations](/analysis/pmc-rapid-review-recommendations-2026) tracks that work.

The harness explanation builds on ASD's separate [Agentic AI harnesses](/policies/asd-agentic-ai-harnesses-2026) guidance, which puts controls in the harness rather than the model. The update gives no date for further revision.
