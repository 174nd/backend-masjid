import { and, eq, not } from "drizzle-orm";
import { db } from "@/config/database";
import { users } from "./models/user.model";
import { createPgRead } from "@/utils/crudpg";
import { HTTPException } from "hono/http-exception";
import { hash, verifyHash } from "@/utils/hash";

export const userService = createPgRead(users, [], {
  pk: "id",
  searchable: ["username", "email"],
  exclude: ["password"],
  nest: true,
});

export const getUserLogin = async (username: string, password: string) => {
  const data = await db
    .select()
    .from(users)
    .where(and(eq(users.username, username.trim())))
    .then((x) => x);

  if (data.length === 0 || !(await verifyHash(password, data[0].password))) {
    throw new HTTPException(404, { message: "user not found" });
  }
  const { password: x, ...userWithoutPassword } = data[0];
  return userWithoutPassword;
};

export const changePasswordUser = async (data: { oldPassword: string, newPassword: string, userId: number }) => {
  const check = await db
    .select()
    .from(users)
    .where(and(eq(users.id, data.userId)))
    .then((x) => x);

  if (check.length === 0 || !(await verifyHash(data.oldPassword, check[0].password))) {
    throw new HTTPException(404, { message: "user not found" });
  }
  const { password: x, ...userWithoutPassword } = await userService
    .updateById(data.userId, {
      password: await hash(data.newPassword),
    })
    .catch((e) => {
      throw new HTTPException(500, { message: e.message });
    });

  return userWithoutPassword;
};



export const insertUserData = async (body: typeof users.$inferInsert) => {
  const isExist = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.username, body.username.trim())))
    .then((x) => x.length > 0);

  if (isExist) throw Error("Username already exists");
  const { password, ...userWithoutPassword } = await userService
    .insert({
      ...body,
      password: await hash(body.password),
    })
    .catch((e) => {
      throw new HTTPException(500, { message: e.message });
    });

  return userWithoutPassword;
};

export const updateUserData = async (id: number, body: typeof users.$inferInsert) => {
  const isExist = await db
    .select()
    .from(users)
    .where(and(eq(users.username, body.username.trim()), not(eq(users.id, id))))
    .then((x) => x.length > 0);
  if (isExist) throw new HTTPException(409, { message: "Username already exists" });

  const { password, ...userWithoutPassword } = await userService
    .updateById(id, {
      ...body,
      password: await hash(body.password),
    })
    .catch((e) => {
      throw new HTTPException(500, { message: e.message });
    });

  return userWithoutPassword;
};

export const checkUserExistById = async (id: number): Promise<boolean> => {
  const isExist = await db
    .select()
    .from(users)
    .where(and(eq(users.id, id)))
    .then((x) => x.length > 0);
  return isExist;
};
