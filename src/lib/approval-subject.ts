/**
 * An editor approves by signing a subject with a passkey registered for
 * policai.org. The subject names exactly what was approved, so a signature
 * cannot be moved to another proposal, and only the editor's authenticator
 * can produce one. Agents hold every other credential in the pipeline.
 */
/**
 * The code an editor compares across the approval page, the decision card and
 * the batch message: the first 16 hex characters of the hash, in groups of four.
 */
export function formatProposalCode(hash: string): string {
  return (hash.slice(0, 16).match(/.{1,4}/g) ?? []).join(' ');
}

export const APPROVAL_RP_ID = 'policai.org';
export const APPROVAL_ORIGIN = 'https://policai.org';
export const APPROVAL_MAILBOX_BRANCH = 'editor-approvals';
export const APPROVAL_MAILBOX_PATH = 'data/editor-approvals.json';
export const EDITOR_PASSKEYS_PATH = 'data/editor-passkeys.json';
/**
 * Base64url "policai-editor-passkey-setup". The setup challenge proves
 * nothing on its own: a key is trusted because the editor hands it over
 * themselves, once, and the registry then cannot change.
 */
export const PASSKEY_SETUP_CHALLENGE = 'cG9saWNhaS1lZGl0b3ItcGFzc2tleS1zZXR1cA';

export interface EditorPasskey {
  /** Base64url credential id. */
  credentialId: string;
  /** Base64url COSE public key. */
  publicKey: string;
  /** The editor this key signs for; becomes the decision's decidedBy. */
  reviewer: string;
  label: string;
  registeredAt: string;
}

export interface EditorApproval {
  subject: string;
  /** When the approve route received the signature. Not itself signed. */
  receivedAt: string;
  response: {
    id: string;
    authenticatorData: string;
    clientDataJSON: string;
    signature: string;
    userHandle?: string;
  };
}

export type ApprovalSubject =
  | { kind: 'source-review'; id: string; proposalHash: string }
  | { kind: 'reconfirm'; batchId: string; entriesHash: string }
  | { kind: 'source-review-batch'; batchId: string; entriesHash: string }
  | { kind: 'verify-register'; id: string; actionHash: string }
  | { kind: 'court-requirement'; id: string; actionHash: string }
  | { kind: 'manual-source-review'; id: string; actionHash: string };

const SUBJECT_ID = '[A-Za-z0-9._-]{1,200}';
const SUBJECT_PATTERN = new RegExp(
  `^(source-review|reconfirm|source-review-batch|verify-register|court-requirement|manual-source-review):(${SUBJECT_ID}):([a-f0-9]{64})$`,
);

export function approvalSubject(subject: ApprovalSubject): string {
  if (subject.kind === 'source-review') {
    return `source-review:${subject.id}:${subject.proposalHash}`;
  }
  if (
    subject.kind === 'verify-register' ||
    subject.kind === 'court-requirement' ||
    subject.kind === 'manual-source-review'
  ) {
    return `${subject.kind}:${subject.id}:${subject.actionHash}`;
  }
  return `${subject.kind}:${subject.batchId}:${subject.entriesHash}`;
}

export function parseApprovalSubject(text: string): ApprovalSubject | null {
  const match = SUBJECT_PATTERN.exec(text);
  if (!match) return null;
  const [, kind, id, hash] = match;
  if (kind === 'source-review') return { kind, id, proposalHash: hash };
  if (
    kind === 'verify-register' ||
    kind === 'court-requirement' ||
    kind === 'manual-source-review'
  ) {
    return { kind, id, actionHash: hash };
  }
  return {
    kind: kind as 'reconfirm' | 'source-review-batch',
    batchId: id,
    entriesHash: hash,
  };
}

export function approvalPageUrl(subject: string): string {
  return `${APPROVAL_ORIGIN}/approve?subject=${encodeURIComponent(subject)}`;
}
