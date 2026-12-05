export interface Finding { level: "block" | "warn"; msg: string; file?: string; line?: number }
export const MAX_BYTES: number;
export const ALLOW: string;
export function scanPath(path: string): Finding[];
export function scanLine(text: string, file?: string): Finding[];
export function addedLines(diff: string): { file: string; line: number; text: string }[];
export function scanStaged(): Finding[];
