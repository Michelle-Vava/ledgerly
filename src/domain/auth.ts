/**
 * Sign-up rules and household roles.
 *
 * Roles, from most to least powerful:
 *   owner  – everything, including members, invitations and deleting data
 *   editor – everything to do with money: transactions, budgets, imports…
 *   viewer – can look, can't change anything
 */
export type Role = "owner" | "editor" | "viewer";

const RANK: Record<Role, number> = { viewer: 0, editor: 1, owner: 2 };

export const ROLE_INFO: Record<Role, { label: string; description: string }> = {
  owner: { label: "Owner", description: "Everything, including members and deleting data" },
  editor: { label: "Editor", description: "Add and change transactions, budgets, rules and imports" },
  viewer: { label: "Viewer", description: "Can see everything, can't change anything" },
};

export function isRole(value: unknown): value is Role {
  return value === "owner" || value === "editor" || value === "viewer";
}

/** True when `role` is at least as powerful as `minimum`. */
export function hasRole(role: Role, minimum: Role): boolean {
  return RANK[role] >= RANK[minimum];
}

export const MIN_PASSWORD_LENGTH = 10;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Deliberately simple: one @, something on each side, a dot in the domain. */
export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

export interface SignupInput {
  name: string;
  email: string;
  password: string;
  householdName: string;
}

export type SignupErrors = Partial<Record<keyof SignupInput | "form", string>>;

export function validateSignup(input: SignupInput): { ok: true; value: SignupInput } | { ok: false; errors: SignupErrors } {
  const errors: SignupErrors = {};
  const name = input.name.trim().replace(/\s+/g, " ");
  const email = normalizeEmail(input.email);
  const householdName = input.householdName.trim().replace(/\s+/g, " ");

  if (name === "") errors.name = "Enter your name.";
  else if (name.length > 60) errors.name = "Keep your name under 60 characters.";
  if (!isValidEmail(email)) errors.email = "Enter a valid email address.";
  errors.password = passwordProblem(input.password, [email, name]) ?? undefined;
  if (!errors.password) delete errors.password;
  if (householdName.length > 60) errors.householdName = "Keep the household name under 60 characters.";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { name, email, password: input.password, householdName: householdName || `${name.split(" ")[0]}'s household` } };
}

const TOO_COMMON = new Set(["password123", "1234567890", "qwertyuiop", "password12", "iloveyou12", "letmein123", "0987654321", "1111111111"]);

/** Why a password isn't acceptable, or null when it is. */
export function passwordProblem(password: string, personal: string[] = []): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (password.length > 200) return "Keep it under 200 characters.";
  const lower = password.toLowerCase();
  if (TOO_COMMON.has(lower) || /^(.)\1+$/.test(password)) return "That password is too easy to guess.";
  // Compare against the name's words and the email's local part, ignoring
  // short fragments ("al") that would reject almost everything.
  const fragments = personal.flatMap((p) => p.toLowerCase().split("@")[0].split(/[^a-z0-9]+/)).filter((f) => f.length >= 4);
  if (fragments.some((f) => lower.includes(f))) return "Don't use your name or email in your password.";
  return null;
}

/** Can `actor` change `target`'s role to `newRole`? Owners can't be left without an owner. */
export function roleChangeProblem(actor: Role, targetCurrent: Role, newRole: Role, ownerCount: number): string | null {
  if (actor !== "owner") return "Only owners can change roles.";
  if (targetCurrent === "owner" && newRole !== "owner" && ownerCount <= 1) return "A household needs at least one owner. Make someone else an owner first.";
  return null;
}
