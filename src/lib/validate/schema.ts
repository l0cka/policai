import { z } from 'zod';
import {
  SHA256,
  isCalendarDateString,
  isNonEmptyString,
  isOneOf,
  isRecord,
  isTimestampString,
} from './primitives';

/**
 * Building blocks for the record schemas. Each field carries the message an
 * editor sees when it is wrong, and a field reports one problem at most.
 */
export function field<T>(accepts: (value: unknown) => boolean, message: Message) {
  return z.custom<T>(accepts, {
    error: typeof message === 'string' ? message : ({ input }) => message(input),
  });
}

type Message = string | ((value: unknown) => string);

/** A message that ends with the rejected value, as in `invalid type "law"`. */
export const quoting = (message: string) => (value: unknown) => `${message} "${value}"`;

export const text = (message: string) => field<string>(isNonEmptyString, message);

export const timestamp = (message: Message) => field<string>(isTimestampString, message);

export const calendarDate = (message: Message) => field<string>(isCalendarDateString, message);

/** Text of at least 20 characters, so that a note says something. */
export const notes = (message: string) =>
  field<string>((value) => isNonEmptyString(value) && value.trim().length >= 20, message);

/** A whole number, zero or more. */
export const count = (message: string) =>
  field<number>((value) => Number.isInteger(value) && Number(value) >= 0, message);

export const sha256 = (message: string) =>
  field<string>((value) => typeof value === 'string' && SHA256.test(value), message);

export const oneOf = <const T extends string>(values: readonly T[], message: Message) =>
  field<T>((value) => isOneOf(values, value), message);

export const textList = (message: string) =>
  field<string[]>((value) => Array.isArray(value) && value.every(isNonEmptyString), message);

export const optionalString = (message: string) => z.string({ message }).optional();

/** A record with these fields. Fields the schema does not name are ignored. */
export const record = <T extends z.ZodRawShape>(fields: T, message: string) =>
  z.object(fields, { message });

/** The problems with one value, each prefixed with the record's label. */
export function schemaErrors(schema: z.ZodType, value: unknown, label: string): string[] {
  const result = schema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => `${label}: ${issue.message}`);
}

/** The record's own id where it has one, otherwise its place in the file. */
export function recordLabel(value: unknown, file: string, index: number): string {
  return isRecord(value) && isNonEmptyString(value.id) ? value.id : `${file}[${index}]`;
}
