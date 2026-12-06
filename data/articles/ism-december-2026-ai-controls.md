---
type: instrument_note
title: "ASD's December 2026 ISM adds AI controls on model changes and training on organisational data"
summary: The December 2026 Information security manual, published on 3 December, adds two AI controls. Contracts with service providers should record the AI models used to deliver a service, their versions and a notice period for changes, and AI applications should be set not to consent to organisational data being used to train or improve models. They join the AI usage policy, agent register and human-approval controls added over the past year.
status: published
publishedAt: 2026-12-07
cites:
  - asd-blueprint-secure-cloud-ai-usage-policy
  - asd-careful-adoption-agentic-ai-services-2026
  - acsc-opportunities-ai-cyber-defence-2026
sources:
  - https://www.cyber.gov.au/ism/2026-12
  - https://www.cyber.gov.au/ism/2026-12/guidelines-for-procurement-and-outsourcing
  - https://www.cyber.gov.au/ism/2026-12/guidelines-for-system-hardening
  - https://www.cyber.gov.au/ism/2026-12/guidelines-for-personnel-security
  - https://www.cyber.gov.au/ism/2026-12/guidelines-for-system-access
  - https://www.cyber.gov.au/ism/2026-12/guidelines-for-system-management
  - https://www.cyber.gov.au/ism/2026-12/cyber-security-principles
  - https://www.cyber.gov.au/ism/2026-12/guidelines-for-enterprise-mobility
  - https://blueprint.asd.gov.au/security-and-governance/policies
image:
  src: "/images/articles/ism-december-2026-ai-controls/lead.jpg"
  alt: "A technician in a red checked shirt crouches at an open server rack in a data centre, with a laptop on the raised floor beside him and cables spilling from the rack."
  width: 2048
  height: 1360
  title: "Technician with laptop working on server rack at NERSC"
  creator: "Derrick Coetzee"
  sourceUrl: "https://commons.wikimedia.org/wiki/File:Technician_with_laptop_working_on_server_rack_at_NERSC.jpg"
  licence: "CC0-1.0"
  licenceUrl: "https://creativecommons.org/publicdomain/zero/1.0/"
  modifications: "resized"
  licenceCheckedAt: "2026-12-07"
---

The Australian Signals Directorate (ASD) published the December 2026 edition of its Information security manual (ISM) on 3 December 2026 ([ISM](https://www.cyber.gov.au/ism/2026-12)). It adds two controls aimed at artificial intelligence (AI): one on the AI models that service providers use, and one on whether AI applications may use an organisation's data to train models ([procurement guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-procurement-and-outsourcing)) ([system hardening guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-system-hardening)).

## What it says

- **AI models in contracts (ISM-2168).** The new control says "the AI models used in the delivery of services, including their versions, and a minimum notification period for any changes to them are documented in contractual arrangements with service providers" ([procurement guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-procurement-and-outsourcing)). ASD's reasoning is that providers "may change these AI models, including their versions or the third parties that supply them, without their customers' knowledge", which "can alter how a customer's data is processed, where it is stored and the security of services" ([procurement guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-procurement-and-outsourcing)). It says this applies whether models are closed source, open source or open weight, and whether they are reached through a third party or self-hosted, and that the notice period should allow for emergency changes such as vulnerability fixes ([procurement guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-procurement-and-outsourcing)).
- **No consent to training (ISM-2169).** The second new control says "AI applications are configured not to consent to the use of organisational data for training, fine-tuning or improving AI models" ([system hardening guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-system-hardening)).
- **AI-paced vulnerability management.** The edition also adds vulnerability management controls, explaining that "AI can increase the speed and scale of vulnerability discovery and exploit development" and that processes should cope with larger volumes of vulnerability information and shorter response timeframes ([system management guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-system-management)).

The new controls sit on top of AI controls ASD marked as updated in earlier editions:

- a general-purpose AI usage policy, ISM-2074, marked updated December 2025 ([personnel security guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-personnel-security)), which ASD's Blueprint for Secure Cloud already lists as an organisational policy requirement ([record](/policies/asd-blueprint-secure-cloud-ai-usage-policy));
- disabling direct access to external public data sources for AI applications that process classified data (ISM-2112) and monitoring AI applications against baselines of expected behaviour (ISM-2114), both marked June 2026, and requiring human approval before AI applications execute "sensitive or high-impact actions" (ISM-2113), marked September 2026 ([system hardening guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-system-hardening));
- a unique identity for each AI agent (ISM-2133) and an AI agent register recording each agent's owner, business purpose, identities, credentials, and the tools, permissions and data it can reach (ISM-2134 and ISM-2135), marked September 2026 ([system access guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-system-access)).

The ISM's principles also include GOV-08, under which the board or executive committee "is accountable for ensuring that artificial intelligence is secure, controllable, human-supervised and used in an ethical and accountable manner" ([ISM principles](https://www.cyber.gov.au/ism/2026-12/cyber-security-principles)). The hardening and access guidelines point readers to ASD's guidance on [careful adoption of agentic AI services](/policies/asd-careful-adoption-agentic-ai-services-2026) ([system hardening guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-system-hardening)) ([system access guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-system-access)).

## Who it affects

ASD says the ISM is intended for chief information security officers, chief information officers, cyber security professionals, and IT and OT managers ([ISM](https://www.cyber.gov.au/ism/2026-12)). It also says an organisation "is not required as a matter of law to comply with the ISM, unless legislation, or a direction given under legislation or by some other lawful authority, compels them to comply" ([ISM](https://www.cyber.gov.au/ism/2026-12)).

Both new controls are marked as applicable at every classification level the ISM uses, from NC to TS ([procurement guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-procurement-and-outsourcing)) ([system hardening guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-system-hardening)). ISM-2168 reaches AI vendors indirectly, through the contracts their customers sign ([procurement guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-procurement-and-outsourcing)).

## Analysis

In Policai's analysis, ISM-2168 is the more consequential change. It treats a silent model swap by a supplier as a security event in its own right, and puts the remedy in procurement: an organisation that follows it would need to know which model, and which version, sits behind each AI-enabled service it buys, and get notice before that changes ([procurement guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-procurement-and-outsourcing)). Because it works through contractual arrangements, it is likely to bite first as contracts are signed or renewed.

ISM-2169 turns a familiar contract worry, vendors training on customer data, into a configuration setting ([system hardening guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-system-hardening)). As worded, it can only be met where an application offers a setting to refuse; the control does not say what an organisation should do with a tool that offers none.

Read together, the ISM's AI controls now run from board accountability (GOV-08) through a usage policy, an agent register and human approval to configuration and contract terms ([ISM principles](https://www.cyber.gov.au/ism/2026-12/cyber-security-principles)) ([personnel security guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-personnel-security)) ([system access guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-system-access)). That makes the ISM the single ASD instrument on the register that sets AI security expectations at each of those layers, while ASD's [Opportunities for AI in cyber defence](/policies/acsc-opportunities-ai-cyber-defence-2026) shows it expects defenders to use AI as well as contain it.
