import { Context, Hono } from "hono";

import { z } from "zod";
import { insertUserData, updateUserData, userService } from "./user.service";
import { insertUserSchema, updateUserSchema } from "./user.schema";
import { createGetDataOptionsFromRequest } from "@/utils/crudpg";
import { validateMiddleware } from "@/middleware/zodFormatter";
import { requireAccessToken } from "@/middleware/auth";

export const userRoutes = new Hono()
  .use("*", requireAccessToken)
  .get("/", async (c: Context) => {
    try {
      const result = await userService.getData(createGetDataOptionsFromRequest(c.req));
      return c.api.success(result.data, "Users retrieved successfully.", 200, result.pagination);
    } catch (error: any) {
      return c.api.error(error.errors || error.message, 404);
    }
  })
  .post("/", validateMiddleware(insertUserSchema), async (c) => {
    try {
      const body = c.var.validated.body;
      const result = await insertUserData(body);
      return c.api.success(result, "User created successfully", 201);
    } catch (error: any) {
      return c.api.error(error.errors || error.message, error.status || 404);
    }
  })
  .patch("/:id", validateMiddleware(updateUserSchema), async (c) => {
    try {
      const {
        body,
        params: { id },
      } = c.var.validated;

      const result = await updateUserData(id, body);
      return c.api.success(result, "User updated successfully", 200);
    } catch (error: any) {
      return c.api.error(error.errors || error.message, error.status || 404);
    }
  })
  .delete("/:id", async (c) => {
    try {
      const id = z.number().parse(parseInt(c.req.param("id")));

      const deletedUser = await userService.deleteById(id);
      return c.api.success(deletedUser, "User deleted successfully", 204);
    } catch (error: any) {
      return c.api.error(error.errors || error.message, 404);
    }
  });
