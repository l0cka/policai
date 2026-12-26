---
type: instrument_note
title: "The AI Safety Institute's first report maps risks that appear when AI agents interact across organisations"
summary: On 10 August 2026 the Department of Industry, Science and Resources published Risks and controls for multi-agent systems as the Australian AI Safety Institute's first publication. Commissioned from Gradient Institute, the report sets out three tiers of governance for AI agents that interact within an organisation, across organisations, or in open environments, and maps failure types, controls, and who can apply them.
status: published
publishedAt: 2026-12-25
cites:
  - asd-careful-adoption-agentic-ai-services-2026
sources:
  - https://www.industry.gov.au/news/report-explores-risks-and-controls-artificial-intelligence-ai-agents
  - https://www.industry.gov.au/publications/risks-and-controls-multi-agent-systems
image:
  src: "/images/articles/aisi-risks-controls-multi-agent-systems-2026/lead.jpg"
  alt: "Bundles of blue, green and orange network cables hang from overhead trays above equipment racks in a computer lab."
  width: 2048
  height: 1138
  title: "Comp lab cables 20171121 131906"
  creator: "Kbh3rd"
  creatorUrl: "https://commons.wikimedia.org/wiki/User:Kbh3rd"
  sourceUrl: "https://commons.wikimedia.org/wiki/File:Comp_lab_cables_20171121_131906.jpg"
  licence: "CC-BY-4.0"
  licenceUrl: "https://creativecommons.org/licenses/by/4.0/"
  modifications: "resized"
  licenceCheckedAt: "2026-12-25"
---

On 10 August 2026 the Department of Industry, Science and Resources published *Risks and controls for multi-agent systems* as the Australian AI Safety Institute's first publication ([news item](https://www.industry.gov.au/news/report-explores-risks-and-controls-artificial-intelligence-ai-agents)). The department commissioned Gradient Institute to undertake the study ([publication](https://www.industry.gov.au/publications/risks-and-controls-multi-agent-systems)).

## What it says

The publication defines an AI agent as a software system that uses a large language model to plan and execute self-directed actions to achieve human-specified goals ([publication](https://www.industry.gov.au/publications/risks-and-controls-multi-agent-systems)). It says that, as organisations deploy AI agents, those agents will increasingly interact with agents used by partners, customers, suppliers and unknown counterparties, and that failures can emerge between agents that no single organisation's controls can reach ([publication](https://www.industry.gov.au/publications/risks-and-controls-multi-agent-systems)).

The report builds its analytical framework around three tiers of agent governance ([publication](https://www.industry.gov.au/publications/risks-and-controls-multi-agent-systems)):

- **Singular governance.** One organisation governs every agent in the system and has unilateral reach over the whole ([publication](https://www.industry.gov.au/publications/risks-and-controls-multi-agent-systems)).
- **Federated governance.** Multiple organisations deploy into a shared environment under an agreed set of rules, and no one organisation controls the whole system ([publication](https://www.industry.gov.au/publications/risks-and-controls-multi-agent-systems)).
- **Open environments.** Agents operate through public infrastructure with no central governing authority, and the governance that exists comes from voluntary standards ([publication](https://www.industry.gov.au/publications/risks-and-controls-multi-agent-systems)).

For each tier, the report examines four types of failure: miscoordination between agents; propagation and contagion of an error, a wrong belief, sensitive data or a malicious instruction; strategic and incentive failures, including conflict or collusion; and infrastructure and environment failures ([publication](https://www.industry.gov.au/publications/risks-and-controls-multi-agent-systems)).

In open environments, the publication outlines two paths: lock an agent down to minimise risks, or adopt voluntary standards and have the agent interact only with other agents meeting the same standards ([publication](https://www.industry.gov.au/publications/risks-and-controls-multi-agent-systems)). It says the report calls the second path polycentric governance, and that this path carries its own new risks ([publication](https://www.industry.gov.au/publications/risks-and-controls-multi-agent-systems)).

## Who it affects

The news item says the report offers a framework to help organisations, policymakers and researchers understand and manage the risks when AI agents interact across organisations ([news item](https://www.industry.gov.au/news/report-explores-risks-and-controls-artificial-intelligence-ai-agents)). The publication says the framework is meant to help practitioners, policymakers and researchers reason about risk, controls and governance as agent interactions start crossing organisational boundaries ([publication](https://www.industry.gov.au/publications/risks-and-controls-multi-agent-systems)).

## Analysis

In Policai's analysis, the report moves the safety question from one agent to the system those agents form. The publication says existing work on AI agent safety has largely focused on the safety of an individual agent, and that a system made up of individually safe and reliable agents is not necessarily a safe and reliable system ([publication](https://www.industry.gov.au/publications/risks-and-controls-multi-agent-systems)). It names [Careful adoption of agentic AI services](/policies/asd-careful-adoption-agentic-ai-services-2026), co-authored by the Australian Signals Directorate, as an example of work on the safety of a single agent ([publication](https://www.industry.gov.au/publications/risks-and-controls-multi-agent-systems)).

In Policai's analysis, the tiers ask who can apply a control. The publication says the controls available for a given risk, and who can act on them, depend on how much governance is shared between the interacting agents, not on the agents' architecture, task or scale ([publication](https://www.industry.gov.au/publications/risks-and-controls-multi-agent-systems)). It also says the infrastructure that polycentric governance requires, such as identity registers, reputation systems and tool registries, is not widely established ([publication](https://www.industry.gov.au/publications/risks-and-controls-multi-agent-systems)).
