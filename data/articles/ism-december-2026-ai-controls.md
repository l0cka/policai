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

The Australian Signals Directorate (ASD) published the December 2026 edition of its Information security manual (ISM) on 3 December 2026 ([ISM](https://www.cyber.gov.au/ism/2026-12)). It adds two controls aimed at artificial intelligence (AI): one on the AI models that service providers use, and one on whether AI applications may let an organisation's data train models ([procurement guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-procurement-and-outsourcing)) ([system hardening guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-system-hardening)).

## What it says

- **AI models in contracts (ISM-2168).** "The AI models used in the delivery of services, including their versions, and a minimum notification period for any changes to them are documented in contractual arrangements with service providers" ([procurement guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-procurement-and-outsourcing)). ASD's reason is that providers "may change these AI models, including their versions or the third parties that supply them, without their customers' knowledge" ([procurement guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-procurement-and-outsourcing)). The notice period should allow for emergency changes such as vulnerability fixes ([procurement guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-procurement-and-outsourcing)).
- **No consent to training (ISM-2169).** "AI applications are configured not to consent to the use of organisational data for training, fine-tuning or improving AI models" ([system hardening guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-system-hardening)).
- **AI-paced vulnerability management.** New vulnerability management controls note that "AI can increase the speed and scale of vulnerability discovery and exploit development" ([system management guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-system-management)).

These join AI controls ASD marked as updated in earlier editions: an AI usage policy (ISM-2074, December 2025), which ASD's Blueprint for Secure Cloud already lists as a [policy requirement](/policies/asd-blueprint-secure-cloud-ai-usage-policy) ([personnel security guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-personnel-security)); human approval before AI applications execute "sensitive or high-impact actions" (ISM-2113) ([system hardening guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-system-hardening)); and a unique identity for each AI agent plus an AI agent register (ISM-2133 to ISM-2135) ([system access guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-system-access)). Principle GOV-08 makes the board or executive committee "accountable for ensuring that artificial intelligence is secure, controllable, human-supervised and used in an ethical and accountable manner" ([ISM principles](https://www.cyber.gov.au/ism/2026-12/cyber-security-principles)). The hardening and access guidelines point to ASD's guidance on [careful adoption of agentic AI services](/policies/asd-careful-adoption-agentic-ai-services-2026) ([system hardening guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-system-hardening)) ([system access guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-system-access)).

## Who it affects

ASD says the ISM is intended for chief information security officers, chief information officers, cyber security professionals, and IT and OT managers, and that an organisation "is not required as a matter of law to comply with the ISM, unless legislation, or a direction given under legislation or by some other lawful authority, compels them to comply" ([ISM](https://www.cyber.gov.au/ism/2026-12)). Both new controls apply at every classification level, from NC to TS ([procurement guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-procurement-and-outsourcing)) ([system hardening guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-system-hardening)). ISM-2168 reaches AI vendors indirectly, through the contracts their customers sign ([procurement guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-procurement-and-outsourcing)).

## Analysis

In Policai's analysis, ISM-2168 is the more consequential change. It treats a silent model swap by a supplier as a security event, and puts the remedy in procurement: an organisation following it would need to know which model and version sits behind each AI-enabled service it buys, and get notice before that changes ([procurement guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-procurement-and-outsourcing)). It is likely to bite first as contracts are signed or renewed.

ISM-2169 turns a familiar contract worry, vendors training on customer data, into a configuration setting ([system hardening guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-system-hardening)). As worded, it can only be met where an application offers a setting to refuse; the control does not say what to do with a tool that offers none.

Read together, the ISM's AI controls now run from board accountability through a usage policy, an agent register and human approval to configuration and contract terms ([ISM principles](https://www.cyber.gov.au/ism/2026-12/cyber-security-principles)) ([personnel security guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-personnel-security)) ([system access guidelines](https://www.cyber.gov.au/ism/2026-12/guidelines-for-system-access)). ASD's [Opportunities for AI in cyber defence](/policies/acsc-opportunities-ai-cyber-defence-2026) shows it also expects defenders to use AI, not only contain it.
