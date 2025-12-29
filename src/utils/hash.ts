import * as bcrypt from "bcryptjs";

export type HashOptions = {
  saltRounds?: number;
  pepper?: string;
};

const DEFAULT_SALT_ROUNDS = 12;

function applyPepper(password: string, pepper?: string) {
  return pepper ? `${password}${pepper}` : password;
}

export async function hash(password: string, options: HashOptions = {}): Promise<string> {
  const saltRounds = options.saltRounds ?? DEFAULT_SALT_ROUNDS;
  const value = applyPepper(password, options.pepper);
  return await bcrypt.hash(value, saltRounds);
}

export async function verifyHash(password: string, hash: string, options: HashOptions = {}): Promise<boolean> {
  const value = applyPepper(password, options.pepper);
  return await bcrypt.compare(value, hash);
}
