---
type: instrument_note
title: "ASD's Essentials guidance treats AI as an asset to scope, not a separate rulebook"
summary: The Australian Signals Directorate's "AI considerations within the Essentials", published on 15 October 2026, says its new Essentials framework applies whether an organisation consumes, develops or deploys AI. It adds AI-specific considerations for enterprise IT, cloud and operational technology, including supplier questions about prompt retention and model training.
status: published
publishedAt: 2026-12-14
cites:
  - asd-careful-adoption-agentic-ai-services-2026
  - acsc-opportunities-ai-cyber-defence-2026
sources:
  - https://www.cyber.gov.au/publication/ai-considerations-within-the-essentials
  - https://www.cyber.gov.au/news/asd-essentials-evolving-our-approach-to-cyber-security-resilience
image:
  src: "/images/articles/asd-essentials-ai-considerations-2026/lead.jpg"
  alt: "Looking into a data centre cabinet, bundles of blue network cables hang in loops from patch panels at the back, held in groups by dark straps."
  width: 1119
  height: 2048
  title: "Ethernet Patch Panel 20171121 130458"
  creator: "Kbh3rd"
  creatorUrl: "https://commons.wikimedia.org/wiki/User:Kbh3rd"
  sourceUrl: "https://commons.wikimedia.org/wiki/File:Ethernet_Patch_Panel_20171121_130458.jpg"
  licence: "CC-BY-4.0"
  licenceUrl: "https://creativecommons.org/licenses/by/4.0/"
  modifications: "resized"
  licenceCheckedAt: "2026-12-14"
---

The Australian Signals Directorate (ASD) published "AI considerations within the Essentials" on 15 October 2026 ([publication](https://www.cyber.gov.au/publication/ai-considerations-within-the-essentials)). ASD says the Essentials framework "applies regardless of whether an organisation consumes, develops or deploys artificial intelligence (AI)" ([publication](https://www.cyber.gov.au/publication/ai-considerations-within-the-essentials)). It launched the Essentials the same day as "an evolution of Australia's widely adopted Essential Eight framework" ([news item](https://www.cyber.gov.au/news/asd-essentials-evolving-our-approach-to-cyber-security-resilience)).

## What it says

- **AI is an asset.** AI assets in scope include internally developed or fine-tuned models, externally provided AI services, training and fine-tuning data, prompts and outputs, and the accounts and non-person identities used by AI agents ([publication](https://www.cyber.gov.au/publication/ai-considerations-within-the-essentials)).
- **Enterprise IT.** Asset identification should cover models, training data, model artefacts and inference endpoints. ASD says to recognise "that prompt injection cannot be completely prevented", so a manipulated model should not be able to exceed the access it has been granted ([publication](https://www.cyber.gov.au/publication/ai-considerations-within-the-essentials)). Supplier assurance should establish where AI providers retain prompts and outputs and whether organisational data is used to train models ([publication](https://www.cyber.gov.au/publication/ai-considerations-within-the-essentials)).
- **Cloud.** Organisations should get executive or delegate approval before enabling software-as-a-service or platform-as-a-service AI functions, and record AI capabilities in their shared responsibility register ([publication](https://www.cyber.gov.au/publication/ai-considerations-within-the-essentials)).
- **Operational technology (OT).** Vital OT should stay available when systems outside the OT environment are not, and automated actions that draw on AI should not be able to compromise safety functions ([publication](https://www.cyber.gov.au/publication/ai-considerations-within-the-essentials)).
- **Accountability.** Under the Information security manual's executive AI accountability principle, the board or executive committee is accountable for ensuring AI is "secure, controllable, human-supervised" and used in an ethical and accountable manner ([publication](https://www.cyber.gov.au/publication/ai-considerations-within-the-essentials)).

The guidance uses "should" throughout. ASD's news item adds that "until associated regulatory changes are communicated by regulators, organisations should continue to meet their current regulatory obligations" ([news item](https://www.cyber.gov.au/news/asd-essentials-evolving-our-approach-to-cyber-security-resilience)).

## Who it affects

The publication is written for cyber security practitioners ([publication](https://www.cyber.gov.au/publication/ai-considerations-within-the-essentials)). ASD says the Essentials gives "Commonwealth entities, critical infrastructure owners and operators, and large organisations" practical measures, and that it will maintain both the Essential Eight and the Essentials during the transition ([news item](https://www.cyber.gov.au/news/asd-essentials-evolving-our-approach-to-cyber-security-resilience)).

## Analysis

In Policai's analysis, the guidance does not create an AI rulebook. It maps AI onto the principles that already exist, and the new content sits in the supplier and cloud items: where a provider keeps prompts, and whether customer data trains its models ([publication](https://www.cyber.gov.au/publication/ai-considerations-within-the-essentials)). The same concerns appear as controls in ASD's [December 2026 ISM update](/analysis/ism-december-2026-ai-controls).

The guidance also treats AI as a defensive tool. It says AI-enabled security products are themselves AI assets and should be governed as such ([publication](https://www.cyber.gov.au/publication/ai-considerations-within-the-essentials)). ASD's separate guidance on [opportunities for AI in cyber defence](/policies/acsc-opportunities-ai-cyber-defence-2026) and on [careful adoption of agentic AI services](/policies/asd-careful-adoption-agentic-ai-services-2026) covers adjacent ground.

Two things remain open. ASD says the AI-specific guidance "will be updated through supporting publications", without dates ([publication](https://www.cyber.gov.au/publication/ai-considerations-within-the-essentials)). The news item gives no end date for the transition from the Essential Eight ([news item](https://www.cyber.gov.au/news/asd-essentials-evolving-our-approach-to-cyber-security-resilience)).
