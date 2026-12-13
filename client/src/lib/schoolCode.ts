// The format of a new or changed school code, checked after trimming and upper-casing. Mirrors routes/admin.js on the
// server, which enforces it.
export const SCHOOL_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{1,18}[A-Z0-9]$/;

export const SCHOOL_CODE_ERROR =
  'School code must be 3 to 20 characters: letters, numbers, hyphens or underscores, starting and ending with a letter or number.';
